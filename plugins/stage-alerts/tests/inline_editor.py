"""Accessible WebKitGTK checks on the disposable host.py display."""
import subprocess
import time

import gi

gi.require_version("Atspi", "2.0")
from gi.repository import Atspi, GLib


def descendants(node):
    yield node
    for index in range(node.get_child_count()):
        child = node.get_child_at_index(index)
        if child:
            yield from descendants(child)


def wait_for(description, lookup, timeout=12):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            result = lookup()
            if result:
                return result
        except GLib.Error:
            # WebKit replaces the accessibility subtree on navigation.
            pass
        time.sleep(0.1)
    raise RuntimeError("Missing Stage editor state: " + description)


def find(role, label):
    def lookup():
        return next((node for node in descendants(Atspi.get_desktop(0))
                     if node.get_role_name() == role and node.get_name() == label), None)
    return wait_for(label, lookup)


def activate(role, label):
    node = find(role, label)
    if not Atspi.Action.do_action(node, 0):
        raise RuntimeError("Could not activate " + label)


def expect_text(root, expected, timeout=6):
    def lookup():
        return any(node.get_text_iface() and expected in Atspi.Text.get_text(node, 0, -1)
                   for node in descendants(root))
    wait_for(expected, lookup, timeout)


def configure(env, document):
    activate("link", "Stage Alerts")
    preview = find("landmark", "Stage preview")
    activate("button", "Play preview")
    expect_text(preview, "Luna sent Rose")
    editor = find("document web", "tiktools.stage-alerts")
    activate("button", "Save document")
    expect_text(editor, "Saved · main")
    activate("button", "New project")
    target = find("entry", "Target document")
    # WebKitGTK exposes Text but may omit EditableText for a web input.
    window = subprocess.check_output(
        ["xdotool", "search", "--onlyvisible", "--name", "RemakeLive Studio|TikTools"], env=env, text=True
    ).splitlines()[-1]
    subprocess.run(["xdotool", "windowfocus", "--sync", window], env=env, check=True)
    if not Atspi.Component.grab_focus(target):
        raise RuntimeError("Could not focus the target document")
    wait_for("input focus", lambda: target.get_state_set().contains(Atspi.StateType.FOCUSED))
    subprocess.run(["xdotool", "key", "ctrl+a", "type", document], env=env, check=True)
    wait_for("edited target", lambda: Atspi.Text.get_text(target, 0, -1) == document)
    activate("button", "Save document")
    expect_text(find("document web", "tiktools.stage-alerts"), "Saved · " + document)
    activate("link", "Live feed")
    find("heading", "Live activity")
    activate("link", "Stage Alerts")
    restored = find("entry", "Target document")
    wait_for("reopened target", lambda: Atspi.Text.get_text(restored, 0, -1) == document)
    return find("landmark", "Stage preview")
