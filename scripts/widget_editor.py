"""Local owner UI for the Event Gateway companion commands."""
import argparse
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import threading
import sys

import gi
gi.require_version("Gtk", "3.0")
gi.require_version("Gdk", "3.0")
gi.require_version("WebKit2", "4.1")
from gi.repository import Gdk, GLib, Gtk, WebKit2

SCRIPTS = Path(__file__).resolve().parent


class Editor(Gtk.Window):
    def __init__(self, root, port, document, session=None):
        if not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", document) or not 1 <= port <= 65535:
            raise ValueError("Invalid document ID or port")
        super().__init__(title="Event Gateway — " + document)
        self.root, self.document = Path(root).resolve(strict=True), document
        self.port = str(port)
        self.url = f"http://127.0.0.1:{port}/widgets/cloud-overlay/#doc={document}"
        self.set_default_size(850, 550)
        self.set_border_width(12)
        layout = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=10)
        self.add(layout)
        bar = Gtk.Box(spacing=8)
        layout.pack_start(bar, False, False, 0)
        self.buttons = {}
        for label, action in [("Reopen", self.open_source), ("Save and publish", self.save),
                              ("Copy OBS URL", self.copy_url), ("Preview published", self.preview)]:
            self.button(bar, label, action)
        pane = Gtk.ScrolledWindow()
        layout.pack_start(pane, True, True, 0)
        self.view = Gtk.TextView(monospace=True, wrap_mode=Gtk.WrapMode.WORD_CHAR)
        self.buffer = self.view.get_buffer()
        pane.add(self.view)
        row = Gtk.Box(spacing=8)
        layout.pack_start(row, False, False, 0)
        row.pack_start(Gtk.Label(label="Private source revision"), False, False, 0)
        self.versions = Gtk.ComboBoxText()
        row.pack_start(self.versions, True, True, 0)
        self.button(row, "Load revision", self.load_revision)
        self.button(row, "Repair output", self.repair)
        self.button(bar, "Ranking / reveal URL", self.setup_dialog)
        self.busy = False
        self.reconcile = False
        self.session = session
        if session:
            self.cloud_bar(layout)
        self.status = Gtk.Label(xalign=0, wrap=True, selectable=True)
        layout.pack_start(self.status, False, False, 0)
        self.connect("delete-event", lambda *_: self.busy or not self.discard())
        self.buffer.set_modified(False)
        self.refresh()
        self.attempt(self.open_source)

    def cloud_request(self, *args):
        result = subprocess.run(
            ["bun", SCRIPTS / "widget-cloud.ts", *args], input=self.session, text=True,
            env={"PATH": os.environ["PATH"]}, cwd=SCRIPTS.parent, check=True,
            timeout=45, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
        return json.loads(result.stdout)

    def cloud_bar(self, layout):
        row = Gtk.Box(spacing=8)
        layout.pack_start(row, False, False, 0)
        self.remote = Gtk.ComboBoxText()
        self.remote.append("", "New Cloud document")
        self.remote.set_active(0)
        self.remote.connect("changed", lambda *_: self.history.remove_all())
        self.history = Gtk.ComboBoxText()
        self.button(row, "List Cloud", self.list_cloud)
        row.pack_start(self.remote, True, True, 0)
        self.button(row, "Back up published", self.backup)
        self.button(row, "Delete Cloud copy", self.remove_cloud)
        row = Gtk.Box(spacing=8)
        layout.pack_start(row, False, False, 0)
        self.button(row, "List revisions", self.list_cloud_revisions)
        row.pack_start(self.history, True, True, 0)
        self.button(row, "Review restore", self.review_cloud)

    def run_cloud(self, action, work, apply):
        if self.busy:
            return
        mutation = action in ("backup", "delete")
        if self.reconcile and mutation:
            self.status.set_text("Unknown Cloud outcome. List Cloud and check revisions before retrying.")
            return
        self.busy = True
        self.get_child().set_sensitive(False)
        self.status.set_text(f"Cloud {action} in progress…")

        def complete(result):
            try:
                if result is None:
                    raise ValueError("No acknowledgement")
                apply(result)
            except (OSError, ValueError, KeyError, TypeError, IndexError, subprocess.SubprocessError):
                if mutation:
                    self.reconcile = True
                    self.history.remove_all()
                    self.status.set_text(f"Cloud {action} outcome unknown. List Cloud and check revisions before retrying.")
                else:
                    self.status.set_text(f"Cloud {action} failed. Check the owner session and network, then refresh.")
            finally:
                self.busy = False
                self.get_child().set_sensitive(True)
            return GLib.SOURCE_REMOVE

        def worker():
            result = None
            try:
                result = work()
            except (OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError):
                # Do not surface owner credentials or helper output in GTK.
                pass
            finally:
                GLib.idle_add(complete, result)

        threading.Thread(target=worker, daemon=True).start()

    def list_cloud(self):
        def display(documents):
            self.remote.remove_all()
            self.remote.append("", "New Cloud document")
            for item in documents:
                self.remote.append(item["id"], str(item.get("name") or "Untitled")[:36] + " · " + item["id"])
            self.remote.set_active(0)
            self.reconcile = False
            self.status.set_text(f"Found {len(documents)} private Cloud documents.")

        self.run_cloud("list", lambda: self.cloud_request("list"), display)

    def selected_cloud(self):
        remote = self.remote.get_active_id()
        if not remote:
            self.status.set_text("List Cloud and select a document first.")
        return remote

    def list_cloud_revisions(self):
        remote = self.selected_cloud()
        if not remote:
            return
        self.history.remove_all()

        def display(items):
            for item in items:
                revision = str(item["revision"])
                self.history.append(revision, "Revision " + revision + (" (current)" if item.get("current") else ""))
            self.history.set_active(0)
            self.status.set_text(f"Found {len(items)} Cloud revisions.")

        self.run_cloud("history", lambda: self.cloud_request("list", remote), display)

    def backup(self):
        if self.buffer.get_modified():
            self.status.set_text("Save or reopen before backing up the published version.")
            return
        remote = self.remote.get_active_id()
        args = [self.root, self.document]
        target = "a new private Cloud document"
        if remote:
            latest = self.history.get_active_id()
            if not latest:
                self.status.set_text("List revisions and select the expected current revision before backup.")
                return
            args.extend([remote, latest])
            target = f"{remote} after revision {latest}"
        if not self.confirm(f"Upload the published source of {self.document} to {target}?"):
            return

        def saved(result):
            if not remote:
                self.remote.append(result["id"], result["id"])
                self.remote.set_active_id(result["id"])
            self.history.remove_all()
            self.status.set_text(f"Backed up {result['id']} revision {result['revision']}.")

        self.run_cloud("backup", lambda: self.cloud_request("backup", *args, "--confirm"), saved)

    def review_cloud(self):
        remote = self.selected_cloud()
        revision = self.history.get_active_id()
        if not remote or not revision or not self.discard():
            return

        def download():
            with tempfile.TemporaryDirectory() as folder:
                path = Path(folder) / "review.json"
                self.cloud_request("download", remote, revision, path)
                return path.read_text(encoding="utf8")

        def review(source):
            self.buffer.set_text(source)
            self.buffer.set_modified(True)
            self.status.set_text("Review all scripts and IDs before saving to " + self.url)

        self.run_cloud("download", download, review)

    def remove_cloud(self):
        remote = self.selected_cloud()
        if not remote or not self.confirm(f"Delete {remote} and ALL its Cloud revisions? Local files stay intact."):
            return

        def removed(_):
            self.remote.remove(self.remote.get_active())
            self.remote.set_active(0)
            self.status.set_text("Deleted Cloud copy " + remote)

        self.run_cloud("delete", lambda: self.cloud_request("delete-all", remote, "--confirm"), removed)

    def button(self, row, label, action):
        button = Gtk.Button.new_with_label(label)
        self.buttons[label] = button
        row.pack_start(button, False, False, 0)
        button.connect("clicked", lambda _: self.attempt(action))

    def attempt(self, action):
        try:
            action()
        except (OSError, ValueError, subprocess.SubprocessError):
            self.status.set_text("Operation failed. Check the source, compiler, folder and Gateway port. "
                                 "Select a trusted revision to repair output.")

    def command(self, tool, action, *args):
        return self.invoke(tool, action, self.document, *args)

    def invoke(self, tool, action, *args):
        env = {k: os.environ[k] for k in ("PATH", "TIKTOOLS_TOOLCHAIN_BIN") if k in os.environ}
        return subprocess.check_output(
            ["bun", SCRIPTS / f"widget-{tool}.ts", self.root, action, *args],
            cwd=SCRIPTS.parent, env=env, timeout=30, stderr=subprocess.DEVNULL, text=True).strip()

    def confirm(self, message):
        dialog = Gtk.MessageDialog(transient_for=self, modal=True, message_type=Gtk.MessageType.WARNING,
                                   buttons=Gtk.ButtonsType.OK_CANCEL, text=message)
        dialog.set_default_response(Gtk.ResponseType.CANCEL)
        answer = dialog.run()
        dialog.destroy()
        return answer == Gtk.ResponseType.OK

    def discard(self):
        return not self.buffer.get_modified() or self.confirm("Discard unsaved changes?")

    def refresh(self):
        self.versions.remove_all()
        try:
            keys = json.loads(self.command("source", "history"))
        except (OSError, ValueError, subprocess.SubprocessError):
            return
        for key in keys:
            self.versions.append(key, key[:20])
        self.versions.set_active(0)

    def read(self, revision=None):
        if not self.discard():
            return
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "source.json"
            self.command("source", "open", path, *([revision] if revision else []))
            self.buffer.set_text(path.read_text(encoding="utf8"))
        self.buffer.set_modified(bool(revision))
        self.status.set_text("Review before saving to the original URL." if revision else "Opened private source.")

    def open_source(self):
        self.read()

    def load_revision(self):
        key = self.versions.get_active_id()
        if not key:
            raise ValueError("Select a revision")
        self.read(key)

    def save(self):
        data = self.buffer.get_text(*self.buffer.get_bounds(), True)
        json.loads(data)
        if not self.confirm("Publish this trusted widget to " + self.url + "?\n"
                            "Existing viewers keep their previous event access. If changing scope, "
                            "stop Gateway before saving and restart it afterwards."):
            return
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "source.json"
            path.write_text(data, encoding="utf8")
            key = self.command("source", "save", path, "--confirm")
        self.buffer.set_modified(False)
        self.refresh()
        self.versions.set_active_id(key)
        self.status.set_text("Published revision " + key)

    def repair(self):
        key = self.versions.get_active_id()
        if not key:
            raise ValueError("Select a trusted private revision")
        if not self.discard() or not self.confirm(
                f"Recompile trusted revision {key} and replace the output at {self.url}? "
                "Stop Gateway before changing event access and restart afterwards."):
            return
        self.command("source", "repair", key, "--confirm")
        self.command("revisions", "check")
        self.buffer.set_modified(False)
        self.open_source()
        self.status.set_text("Repaired output at " + self.url)

    def setup_dialog(self):
        dialog = Gtk.Dialog(title="Ranking or reveal browser source", transient_for=self, modal=True)
        dialog.add_buttons("Cancel", Gtk.ResponseType.CANCEL, "Find URL", Gtk.ResponseType.OK)
        form = dialog.get_content_area()
        form.set_border_width(12)
        form.set_spacing(8)
        ranking = Gtk.Entry(placeholder_text="Ranking ID")
        competition = Gtk.Entry(placeholder_text="Competition ID (reveal only)")
        kind = Gtk.ComboBoxText()
        kind.append("ranking", "Ranking")
        kind.append("reveal", "Reveal")
        kind.set_active(0)
        competition.set_sensitive(False)
        kind.connect("changed", lambda selector: competition.set_sensitive(selector.get_active_id() == "reveal"))
        for control in (kind, ranking, competition):
            form.add(control)
        dialog.show_all()
        accepted = dialog.run() == Gtk.ResponseType.OK
        values = kind.get_active_id(), ranking.get_text().strip(), competition.get_text().strip()
        dialog.destroy()
        if accepted:
            self.setup_url(*values)

    def setup_url(self, kind, ranking, competition):
        if not ranking or (kind == "reveal" and not competition):
            self.status.set_text("Enter a ranking ID and, for reveal, a competition ID.")
            return
        args = [self.port, kind, ranking]
        if kind == "reveal":
            args.append(competition)
        try:
            url = self.invoke("revisions", "setup", *args)
        except subprocess.CalledProcessError:
            if not self.confirm("No unique verified URL found. Create a starter only if missing for "
                                + " / ".join(args[1:]) + "?"):
                return
            url = self.invoke("revisions", "setup", *args, "--confirm")
        self.copy_verified(url)

    def copy_url(self):
        self.copy_verified(self.url)

    def copy_verified(self, url):
        prefix = f"http://127.0.0.1:{self.port}/widgets/cloud-overlay/#doc="
        document = url.removeprefix(prefix)
        if not url.startswith(prefix) or not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", document):
            raise ValueError("Unexpected widget URL")
        self.invoke("revisions", "listener", document, self.port)
        clipboard = Gtk.Clipboard.get(Gdk.SELECTION_CLIPBOARD)
        clipboard.set_text(url, -1)
        clipboard.store()
        self.status.set_text("Copied " + url)

    def preview(self):
        self.command("revisions", "listener", self.port)
        window = Gtk.Window(title="Published preview", transient_for=self, destroy_with_parent=True)
        window.set_default_size(720, 405)
        browser = WebKit2.WebView.new_with_context(WebKit2.WebContext.new_ephemeral())
        browser.get_settings().set_enable_write_console_messages_to_stdout(False)
        window.add(browser)
        window.show_all()
        browser.load_uri(self.url + "&demo=1")
        return browser


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("root")
    parser.add_argument("port", type=int)
    parser.add_argument("document")
    parser.add_argument("--cloud-session", action="store_true", help="Read owner session from a private pipe")
    args = parser.parse_args()
    session = None
    if args.cloud_session:
        if sys.stdin.isatty():
            parser.error("Supply the session through a private input pipe")
        session = sys.stdin.read(16385).strip()
        if not session or len(session) > 16384 or any(c.isspace() for c in session):
            parser.error("Expected one owner session")
    editor = Editor(args.root, args.port, args.document, session)
    editor.connect("destroy", Gtk.main_quit)
    editor.show_all()
    Gtk.main()
