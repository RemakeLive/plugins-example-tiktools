"""Run against a disposable host and a locally built package. No user profile."""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time
import uuid

parser = argparse.ArgumentParser()
parser.add_argument("cli", type=Path)
parser.add_argument("package", type=Path)
parser.add_argument("--desktop", type=Path, help="Linux portable directory, inside the isolated Xvfb wrapper")
parser.add_argument("--inline", action="store_true", help="Exercise the unmodified Linux UI with AT-SPI")
args = parser.parse_args()
if args.inline and not args.desktop:
    parser.error("--inline requires --desktop")
plugin = "tiktools.stage-alerts"
cli = [args.cli.resolve(), "--json"]


def desktop_fixture(home, env):
    # Only ever inspect a clipboard on the private virtual display we started.
    if not os.environ.get("DISPLAY") or not os.environ.get("XAUTHORITY"):
        raise RuntimeError("Use the --desktop wrapper with a private display")
    for key in ("DISPLAY", "XAUTHORITY", "DBUS_SESSION_BUS_ADDRESS", "LANG"):
        if key in os.environ:
            env[key] = os.environ[key]
    (home / "runtime").mkdir(mode=0o700)
    env.update(GIO_USE_VFS="local", GDK_BACKEND="x11", XDG_RUNTIME_DIR=home / "runtime",
               LIBGL_ALWAYS_SOFTWARE="1", WEBKIT_DISABLE_DMABUF_RENDERER="1")
    if args.inline:
        env.update(GTK_MODULES="atk-bridge", LANG="C.UTF-8")
        return [args.desktop.resolve() / "tiktools-desktop"]
    for file in ("tiktools-desktop", "tiktools-toolchain"):
        shutil.copy2(args.desktop / file, home / file)
    web = home / "web"
    web.mkdir()
    (web / "index.html").write_text('<!doctype html><title>Test Home</title><script src="/probe.js"></script>')
    (web / "probe.js").write_text("""
        window.__tiktools_receive_batch__ = () => {};
        setInterval(() => window.__tiktoolsOwnerIpc.postMessage(JSON.stringify({
          type: 'plugin-ui-open', pluginId: 'tiktools.stage-alerts', pageId: 'alerts'
        })), 1500);
    """)
    return [home / "tiktools-desktop"]


def expect_visible(env, expected, timeout):
    def read(*cmd):
        return subprocess.check_output(cmd, env=env, timeout=3, text=True, stderr=subprocess.DEVNULL)

    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            windows = read("xdotool", "search", "--onlyvisible", "--name", "Stage").splitlines()
            if windows:
                read("xdotool", "windowfocus", "--sync", windows[-1], "key", "ctrl+a", "ctrl+c")
                time.sleep(0.15)
                if expected in read("xclip", "-selection", "clipboard", "-o"):
                    return
        except subprocess.CalledProcessError:
            pass
        time.sleep(0.2)
    raise RuntimeError("Stage text did not appear on the private display")


def check(home):
    env = dict(PATH=os.environ["PATH"], HOME=home, TIKTOOLS_HOME=home, TIKTOOLS_DATA_DIR=home / "data",
               TIKTOOLS_IPC_NAME="stage-" + uuid.uuid4().hex, TIKTOOLS_CLOUD_ORIGIN="",
               TIKTOOLS_DEV_PLUGINS_DIR=home / "dev", TIKTOOLS_BUILTIN_PLUGINS_DIR=home / "builtin",
               TIKTOOLS_BUNDLED_PROVIDERS_DIR=home / "bundled")

    def call(*params):
        return json.loads(subprocess.check_output([*cli, *params], env=env, timeout=15))

    command = desktop_fixture(home, env) if args.desktop else [cli[0], "host", "--ipc"]
    registry = None
    if args.inline:
        from inline_editor import Atspi
        paths = (Path("/usr/lib/at-spi2-registryd"), Path("/usr/libexec/at-spi2-registryd"))
        registry_path = next((path for path in paths if path.is_file()), None)
        if not registry_path:
            raise RuntimeError("Install at-spi2-core to test the inline editor")
        registry = subprocess.Popen([registry_path], env=env)
    try:
        if args.inline:
            Atspi.init()
        host = subprocess.Popen(command, env=env)
        exercise(host, env, call)
    finally:
        if registry:
            registry.terminate()
            registry.wait(timeout=10)


def exercise(host, env, call):
    try:
        for _ in range(50):
            if host.poll() is not None:
                raise RuntimeError("Isolated host exited")
            if not subprocess.run([*cli, "plugin", "list"], env=env, capture_output=True, timeout=10).returncode:
                break
            time.sleep(0.2)
        else:
            raise RuntimeError("Host never became ready")
        template = plugin + "/gift-alert"
        assert template not in json.dumps(call("template", "list"))
        call("plugin", "install", args.package.resolve(), "--yes", "--allow-unsigned")
        call("plugin", "enable", plugin)
        assert template in json.dumps(call("template", "list"))
        target = "main" if args.desktop else "stage1"
        if args.inline:
            from inline_editor import configure, expect_text
            target = "stage-local"
            preview = configure(env, target)
            settings = call("plugin", "settings", "get", plugin)["values"]
            assert json.loads(settings["scene"])["document"] == target
            assert [item["document"] for item in json.loads(settings["projects"])] == ["main"]
        result = call("template", "import", "--from-catalog", template, "--param", "document=" + target)
        if args.desktop and not args.inline:
            expect_visible(env, "Luna sent Rose", 20)
        action = result["imported"][0]["actions"][0]["id"]
        call("template", "import", "--from-catalog", plugin + "/winner-alert", "--param", "document=" + target)
        cases = [
            (dict(type="live.gift", id="sample", user=dict(uniqueId="Milo"), data=dict(giftName="Sun")),
             "gift", "Milo sent Sun"),
            (dict(type="competition.winner.selected", id="final", data=dict(winnerId="Luna", winnerScore=42,
                   competitionId="demo", rankingId="top", creatorId="host", roomId="42", generation=1)),
             "winner", "Luna · 42"),
        ]
        for event, kind, text in cases:
            with subprocess.Popen([*cli, "api", "events", "--topics", "plugin.event", "--max-events", "1",
                                   "--timeout", "10"], env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE) as watch:
                time.sleep(0.5)
                result = call("automation", "fire", "--trigger", event["type"], "--event", json.dumps(event))
                assert result["matched"] == 1
                data = json.loads(watch.communicate(timeout=15)[0])["data"]
                assert data["pluginId"] == plugin and data["eventType"] == "overlay.alert"
                assert data["event"]["kind"] == kind
                assert data["event"]["text"] == text and data["event"]["document"] == target
                if args.inline:
                    expect_text(preview, text)
                elif args.desktop:
                    expect_visible(env, text, 4)
        call("plugin", "disable", plugin)
        assert action in json.dumps(call("automation", "list"))
        call("plugin", "uninstall", plugin)
        assert action in json.dumps(call("automation", "list"))
        print("Stage package, template, routed alert and automation retention passed")
    finally:
        host.terminate()
        host.wait(timeout=10)


if args.desktop:
    # xvfb-run owns the server and Xauthority lifetime. Never fall back to
    # the caller's desktop or touch its clipboard.
    if not globals().get("_stage_xvfb_child"):
        clean = {key: os.environ[key] for key in ("PATH", "LANG") if key in os.environ}
        clean["PYTHONDONTWRITEBYTECODE"] = "1"
        runner = ("import os, runpy, sys; sys.argv.pop(0); "
                  "sys.path.insert(0, os.path.dirname(os.path.abspath(sys.argv[0]))); "
                  "runpy.run_path(sys.argv[0], init_globals={'_stage_xvfb_child': True})")
        subprocess.run(["dbus-run-session", "--", "xvfb-run", "-a", sys.executable, "-c", runner, *sys.argv],
                       env=clean, check=True)
        sys.exit(0)

with tempfile.TemporaryDirectory() as directory:
    check(Path(directory))
