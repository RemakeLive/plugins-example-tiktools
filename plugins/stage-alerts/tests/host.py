"""Run against a disposable host and a locally built package. No user profile."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import tempfile
import time
import uuid

parser = argparse.ArgumentParser()
parser.add_argument("cli", type=Path)
parser.add_argument("package", type=Path)
args = parser.parse_args()
plugin = "tiktools.stage-alerts"
cli = [args.cli.resolve(), "--json"]


def check(home):
    env = dict(PATH=os.environ["PATH"], HOME=home, TIKTOOLS_HOME=home, TIKTOOLS_DATA_DIR=home / "data",
               TIKTOOLS_IPC_NAME="stage-" + uuid.uuid4().hex, TIKTOOLS_CLOUD_ORIGIN="",
               TIKTOOLS_DEV_PLUGINS_DIR=home / "dev", TIKTOOLS_BUILTIN_PLUGINS_DIR=home / "builtin",
               TIKTOOLS_BUNDLED_PROVIDERS_DIR=home / "bundled")

    def call(*params):
        return json.loads(subprocess.check_output([*cli, *params], env=env, timeout=15))

    host = subprocess.Popen([cli[0], "host", "--ipc"], env=env)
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
        result = call("template", "import", "--from-catalog", template, "--param", "document=stage1")
        action = result["imported"][0]["actions"][0]["id"]
        with subprocess.Popen([*cli, "api", "events", "--topics", "plugin.event", "--max-events", "1",
                               "--timeout", "10"], env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE) as watch:
            time.sleep(0.5)
            event = dict(type="live.gift", id="sample", user=dict(uniqueId="Luna"), data=dict(giftName="Rose"))
            assert call("automation", "fire", "--trigger", "live.gift", "--event", json.dumps(event))["matched"] == 1
            data = json.loads(watch.communicate(timeout=15)[0])["data"]
            assert data["pluginId"] == plugin and data["eventType"] == "overlay.alert"
            assert data["event"]["text"] == "Luna sent Rose" and data["event"]["document"] == "stage1"
        call("plugin", "disable", plugin)
        assert action in json.dumps(call("automation", "list"))
        call("plugin", "uninstall", plugin)
        assert action in json.dumps(call("automation", "list"))
        print("Stage package, template, routed alert and automation retention passed")
    finally:
        host.terminate()
        host.wait(timeout=10)


with tempfile.TemporaryDirectory() as directory:
    check(Path(directory))
