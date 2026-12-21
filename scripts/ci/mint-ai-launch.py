"""Pre-login test of two signed APKs. No account, external requests or captured media."""
import os
from pathlib import Path
import subprocess
import time
from xml.etree import ElementTree

APP = "com.mintenance.app"
if os.getenv("RUNNER_ENVIRONMENT") != "github-hosted" or os.getenv("GITHUB_REF") != "refs/heads/qa/mint-ai-launch-63":
    raise SystemExit("Requires a disposable hosted runner")


def adb(*args):
    return subprocess.check_output(["adb", "-e", *args], timeout=100, text=True, stderr=subprocess.DEVNULL).strip()


def diagnostics():
    # Never publish device logs or UI hierarchies.
    log = adb("logcat", "-d", "-t", "1500")
    patterns = ["FATAL EXCEPTION", "AndroidRuntime", "JavascriptException", "ReferenceError", "TypeError",
                "TextEncoder", "TextDecoder", "expo-camera", "ExpoCamera", "VideoThumbnails",
                "fast-png", "iobuffer", "pako", "Cannot find native module", "is not registered",
                "Cannot read property", "property of undefined", "is not a function", "SyntaxError",
                "NativeModule", "UnsatisfiedLinkError", "ANR in " + APP, "Fatal signal"]
    print("Observed diagnostics", [p for p in patterns if p in log], flush=True)


def assert_offline():
    if (adb("shell", "settings", "get", "global", "airplane_mode_on") != "1" or
            adb("shell", "ip", "route", "show", "default").strip()):
        raise SystemExit("Emulator not isolated")


def launch(version):
    assert_offline()
    print("Testing version", version, flush=True)
    if "Success" not in adb("install", "-r", str(Path(os.environ["RUNNER_TEMP"]) / f"{version}.apk")):
        raise SystemExit("Install error")
    adb("shell", "input", "keyevent", "KEYCODE_HOME")
    time.sleep(4)
    adb("logcat", "-c")
    report = adb("shell", "am", "start", "-W", "-n", APP + "/.MainActivity")
    print("Launch", "ok" if "Status: ok" in report else "timeout" if "Status: timeout" in report else "other",
          "activity resolved", "MainActivity" in report, flush=True)
    for _ in range(10):
        time.sleep(2)
        try:
            adb("shell", "uiautomator", "dump", "/sdcard/window.xml")
            nodes = ElementTree.fromstring(adb("exec-out", "cat", "/sdcard/window.xml")).iter("node")
            visible = [n for n in nodes if n.get("package") == APP]
        except (ElementTree.ParseError, subprocess.CalledProcessError):
            continue
        labels = {"Sign in to an existing account", "Skip onboarding", "Sign in", "Get started", "Log in"}
        if any(n.get("resource-id", "").endswith("login-submit") or n.get("text") in labels or
               n.get("content-desc") in labels for n in visible):
            print("Interactive welcome or login controls present", version, flush=True)
            adb("shell", "am", "force-stop", APP)
            return True
    diagnostics()
    adb("shell", "am", "force-stop", APP)
    return False


adb("wait-for-device")
adb("shell", "input", "keyevent", "KEYCODE_WAKEUP")
adb("shell", "cmd", "connectivity", "airplane-mode", "enable")
adb("shell", "svc", "wifi", "disable")
adb("shell", "svc", "data", "disable")
time.sleep(5)
if "package:" + APP in adb("shell", "pm", "list", "packages", APP).splitlines():
    raise SystemExit("Fresh emulator required")
baseline = launch(62)
updated = launch(63)
if "Success" not in adb("uninstall", APP):
    raise SystemExit("Could not reset disposable test device")
fresh = launch(63)
print("Baseline, upgrade, fresh", baseline, updated, fresh)
if not (baseline and updated and fresh):
    raise SystemExit(1)
