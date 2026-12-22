"""Run only through the disposable Xvfb gateway harness."""
import json
from pathlib import Path
import sys
from widget_editor import Editor, Gdk, Gtk
from gi.repository import GLib

root, port = sys.argv[1:]
editor = Editor(root, int(port), "test-native")
editor.show_all()
editor.confirm = lambda _: True
doc = {"title": "Final", "behavior": {"type": "reveal", "rankingId": "season",
       "competitionId": "final"}, "template": "<template><strong>{{ winner }}</strong></template>"}
editor.buffer.set_text(json.dumps(doc))
editor.buttons["Save and publish"].clicked()
first = editor.versions.get_active_id()
assert first, editor.status.get_text()
editor.copy_url()
assert Gtk.Clipboard.get(Gdk.SELECTION_CLIPBOARD).wait_for_text() == (
    f"http://127.0.0.1:{port}/widgets/cloud-overlay/#doc=test-native")
doc["title"] = "Revised"
editor.buffer.set_text(json.dumps(doc))
editor.confirm = lambda _: False
editor.save()
assert editor.versions.get_active_id() == first
editor.confirm = lambda _: True
editor.save()
assert editor.versions.get_active_id() != first
editor.open_source()
assert "Revised" in editor.buffer.get_text(*editor.buffer.get_bounds(), True)
manifest = Path(root) / "tiktools.event-gateway/documents/test-native.json"
manifest.unlink()
editor.versions.set_active_id(first)
editor.load_revision()
assert not manifest.exists()
editor.save()
assert json.loads(manifest.read_bytes())["sourceRevision"] == first
browser = editor.preview()
observed = []


def result(view, task):
    value = view.evaluate_javascript_finish(task).to_string()
    if "Ana" in value:
        observed.append(True)
        Gtk.main_quit()


def inspect():
    browser.evaluate_javascript("document.body.innerText", -1, None, None, None, result)
    return True


GLib.timeout_add(300, inspect)
GLib.timeout_add_seconds(20, Gtk.main_quit)
Gtk.main()
assert observed, "Expected the demo winner in WebKit"
print("GTK save, cancel, reopen, clipboard, repair and WebKit preview passed")
