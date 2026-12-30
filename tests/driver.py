import json, subprocess, socket, time, urllib.request, urllib.error, pathlib


class Driver:
    def __init__(self):
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            port = s.getsockname()[1]
        self.host = f"http://127.0.0.1:{port}"
        self.process = subprocess.Popen(
            ["/usr/bin/chromedriver", f"--port={port}"], stdout=subprocess.DEVNULL
        )
        self.base = ""
        for i in range(100):
            try:
                self.call("GET", "/status")
                break
            except OSError:
                time.sleep(0.05)
        try:
            self.base = (
                "/session/"
                + self.call(
                    "POST",
                    "/session",
                    dict(
                        capabilities=dict(
                            alwaysMatch={
                                "browserName": "chrome",
                                "goog:loggingPrefs": {"browser": "ALL"},
                                "goog:chromeOptions": {
                                    "binary": "/usr/bin/chromium",
                                    "args": [
                                        "--headless",
                                        "--disable-background-networking",
                                        "--disable-component-update",
                                        "--no-first-run",
                                        "--disable-dev-shm-usage",
                                        "--mute-audio",
                                        "--no-default-browser-check",
                                        "--disable-sync",
                                    ],
                                },
                            }
                        )
                    ),
                )["sessionId"]
            )
        except:
            self.process.terminate()
            raise

    def __enter__(self):
        return self

    def __exit__(self, *args):
        try:
            self.call("DELETE", "")
        finally:
            self.process.terminate()
            self.process.wait()

    def call(self, method, path, data=None):
        if method == "POST" and data == None:
            data = {}
        req = urllib.request.Request(
            self.host + self.base + path,
            data=json.dumps(data).encode() if data is not None else None,
            method=method,
            headers={"Content-Type": "application/json"},
        )
        try:
            with urllib.request.urlopen(req, timeout=40) as r:
                return json.load(r)["value"]
        except urllib.error.HTTPError as e:
            raise RuntimeError(json.load(e)["value"]["message"]) from None

    def get(self, url):
        self.call("POST", "/url", dict(url=url))

    def execute_cdp_cmd(self, cmd, params):
        return self.call("POST", "/goog/cdp/execute", dict(cmd=cmd, params=params))

    def execute_script(self, script, *args):
        return self.call("POST", "/execute/sync", dict(script=script, args=args))

    def get_log(self, t):
        return self.call("POST", "/se/log", dict(type=t))

    def save_screenshot(self, path):
        import base64

        pathlib.Path(path).write_bytes(
            base64.b64decode(self.call("GET", "/screenshot"))
        )

    def find_element(self, kind, selector):
        eid = next(
            iter(
                self.call(
                    "POST",
                    "/element",
                    dict(
                        using="css selector",
                        value=("#" if kind == "id" else "") + selector,
                    ),
                ).values()
            )
        )

        class Element:
            def click(_):
                return self.call("POST", f"/element/{eid}/click")

            def is_displayed(_):
                return self.call("GET", f"/element/{eid}/displayed")

            def send_keys(_, text):
                return self.call(
                    "POST", f"/element/{eid}/value", dict(text=text, value=list(text))
                )

        return Element()


class By:
    ID = "id"
    CSS_SELECTOR = "css selector"
