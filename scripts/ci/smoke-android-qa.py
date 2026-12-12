"""Smoke test an isolated, newly installed staging APK. No account required."""
import os
import re
import subprocess
import time
import xml.etree.ElementTree as ET

PACKAGE = "com.mintenance.app.staging"


def adb(*args):
    return subprocess.check_output(["adb", *args], timeout=90, text=True).strip()


def tree():
    adb("shell", "uiautomator", "dump", "/sdcard/window.xml")
    return list(ET.fromstring(adb("exec-out", "cat", "/sdcard/window.xml")).iter("node"))


def tap(node):
    x, y, right, bottom = map(int, re.findall(r"\d+", node.get("bounds")))
    adb("shell", "input", "tap", str((x + right) // 2), str((y + bottom) // 2))


adb("install", os.path.join(os.environ["RUNNER_TEMP"], "qa.apk"))
adb("shell", "am", "start", "-W", "-n", PACKAGE + "/.MainActivity")
deadline = time.monotonic() + 100
previous = None
while time.monotonic() < deadline:
    time.sleep(2)
    nodes = tree()
    ids = {node.get("resource-id").split("/")[-1] for node in nodes}
    if ids != previous:
        print("Visible controls", sorted(ids - {""}), flush=True)
        previous = ids
    inputs = [node for node in nodes if node.get("package") == PACKAGE
              and node.get("class") == "android.widget.EditText"]
    if len(inputs) >= 2 and "login-submit" in ids:
        for field in inputs[:2]:
            tap(field)
            time.sleep(1)
            if not any(n.get("bounds") == field.get("bounds") and n.get("focused") == "true"
                       for n in tree()):
                raise SystemExit("Field did not retain focus")
            adb("shell", "input", "keyevent", "KEYCODE_BACK")
            time.sleep(1)
        print("Staging app opened, both sign-in fields accepted focus")
        break
    for node in nodes:
        if node.get("package") == PACKAGE and node.get("text").lower() in {"sign in", "log in", "skip"} and not inputs:
            tap(node)
            break
        if node.get("resource-id").endswith("permission_deny_button"):
            tap(node)
            break
else:
    raise SystemExit("Login form was not ready within 100 seconds")
