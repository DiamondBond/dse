#!/usr/bin/env python3
"""Production UI with short, synthetic stereo probes. Requires ChromeDriver and FFmpeg."""

from browser import server, until, Driver, ROOT, probes
from pathlib import Path
import contextlib, argparse, json, tempfile, subprocess, wave, random, time, math
from array import array


def signals(root):
    rng = random.Random(129)
    samples = array("h", (rng.randint(-8200, 8200) for _ in range(2 * 44100)))
    for ch in (1, 2, 6):
        with wave.open(str(root / f"{ch}.wav"), "wb") as f:
            f.setparams((ch, 2, 44100, 0, "NONE", ""))
            f.writeframes(samples.tobytes() * 6)
    # A left-only tone reaches the right ear in Spatial and vanishes there in bypass.
    tone = array("h")
    for i in range(44100):
        tone.extend((round(6500 * math.sin(2 * math.pi * 1013 * i / 44100)), 0))
    with wave.open(str(root / "left.wav"), "wb") as f:
        f.setparams((2, 2, 44100, 0, "NONE", ""))
        f.writeframes(tone.tobytes() * 12)
    (root / "invalid.wav").write_text("Not audio")
    for ext in ("flac", "mp3", "m4a"):
        # The MP3 has embedded artwork. Switching to the M4A must restore
        # the local DSE cover, even with the network disconnected.
        art = []
        if ext == "mp3":
            art = [
                "-f", "lavfi", "-i", "color=white:s=32x32:d=0.04",
                "-map", "0:a", "-map", "1:v", "-c:v", "png",
                "-disposition:v", "attached_pic",
            ]
        subprocess.run(
            [
                "ffmpeg",
                "-loglevel",
                "error",
                "-i",
                str(root / "2.wav"),
                *art,
                "-metadata",
                "title=Test signal",
                "-metadata",
                "artist=Local test",
                str(root / ("2." + ext)),
            ],
            check=True,
        )


def run(d, url, files):
    js = d.execute_script

    def yes(expression, timeout=9):
        try:
            return until(lambda: js("return " + expression), timeout)
        except RuntimeError:
            raise AssertionError(
                (
                    expression,
                    js(
                        "return [document.title,document.querySelector('#issue')?.textContent,document.querySelector('#pending')?.textContent]"
                    ),
                    d.get_log("browser"),
                )
            ) from None

    def click(sel):
        d.find_element("css selector", sel).click()

    def setval(sel, value):
        js(
            "const target=document.querySelector(arguments[0]);target.value=arguments[1];target.dispatchEvent(new Event('input',{bubbles:true}));",
            sel,
            value,
        )

    def size(w, h):
        d.execute_cdp_cmd(
            "Emulation.setDeviceMetricsOverride",
            dict(width=w, height=h, deviceScaleFactor=1, mobile=False),
        )
        # A resize can finish before the media query moves Controls between
        # the desktop panel and the phone sheet. Wait for the actual layout.
        if js("return !!document.getElementById('controls')"):
            host = "sheet" if w <= 820 else "sound-host"
            yes(f"innerWidth==={w} && el('{host}').contains(el('controls'))")

    def load(file):
        d.find_element("id", "file").send_keys(str(files / file))

    def hover(sel):
        x, y = js(
            "const r=document.querySelector(arguments[0]).getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]",
            sel,
        )
        d.execute_cdp_cmd("Input.dispatchMouseEvent", dict(type="mouseMoved", x=x, y=y))
        time.sleep(0.18)
        return js(
            "const s=getComputedStyle(document.querySelector(arguments[0]));return [s.backgroundColor,s.outlineStyle]",
            sel,
        )

    size(1420, 970)
    d.get(url)
    yes("document.querySelector('details:not([open]) summary')?.textContent==='Legacy web player'")
    yes("!document.querySelector('script, audio, #controls') && !document.body.innerText.includes('Shanling Q2')")
    yes("document.querySelector('.desktop a').href==='https://github.com/DiamondBond/dse-desktop/releases/latest'")
    yes("document.querySelector('nav a[href=\"reference/publications/studio-and-spatial.html\"]') && "
        "!!document.querySelector('nav a[href=\"reference/spec/\"]')")
    for w, h in [(320, 640), (390, 844), (1420, 970)]:
        size(w, h)
        yes("document.documentElement.scrollWidth<=innerWidth && document.querySelector('.desktop a').getBoundingClientRect().bottom<=innerHeight")
    click("summary")
    yes("document.querySelector('details').innerText.includes('resample') && document.querySelector('details a').href===document.querySelector('.desktop a').href")
    click('details a[href="player.html"]')
    yes("document.querySelector('.legacy')?.innerText.includes('resample') && document.querySelector('.legacy a').textContent==='DSE Desktop'")
    yes("document.querySelector('#import')?.disabled===false", 20)
    js("window.el=id=>document.getElementById(id)")
    default_cover = (
        "!el('cover').hidden && el('art').hidden && el('cover').naturalWidth > 0 && "
        "new URL(el('cover').currentSrc).pathname.endsWith('/assets/cover.svg')"
    )
    yes(default_cover)
    pin = json.loads(
        (ROOT / "app/pin.mjs").read_text().split("export const pin = ", 1)[1].rstrip(";\n")
    )
    assert js("return el('engine-version').textContent") == pin["version"]
    assert js("return el('version').textContent") == (
        f"DSE {pin['version']} · Player {pin['player']}"
    )
    yes("document.querySelector('.brand img').naturalWidth > 0")
    yes(
        "[...document.querySelectorAll('footer nav a')].map(a=>a.textContent).join(',')==='Sources,Notices' && "
        "document.querySelector('.listening-note').innerText.includes('Your music stays on this device.') && "
        "!document.querySelector('#lock') && document.body.innerText.split('Your music stays on this device.').length===2"
    )
    yes(
        "document.querySelector('.desktop a').href==='https://github.com/DiamondBond/dse-desktop/releases/latest' && "
        "document.querySelector('.desktop a').textContent==='Download DSE Desktop' && "
        "document.querySelector('.desktop a').getBoundingClientRect().height>=40 && "
        "!document.body.textContent.includes('Shanling Q2')"
    )
    yes(
        "document.title==='Legacy web player · DSE' && el('auto').getAttribute('aria-pressed')==='true' && "
        "!el('auto').disabled && el('manual').getAttribute('aria-pressed')==='false' && "
        "el('trim').disabled && el('trim-value').textContent==='0 dB'"
    )
    yes(
        "el('state').textContent==='DSE On · Spatial' && el('smart').value==='2' && el('contrast').value==='1' && el('dynamics').value==='3'"
    )
    for theme in range(2):
        for sel in ["#power", "#match", "#advanced summary"]:
            assert hover(sel) == ["rgba(0, 0, 0, 0)", "none"], sel
        click("#theme")
    yes("el('hint-3').ariaHidden==='false' && el('hint-4').ariaHidden==='true'")
    print("Hover and defaults verified in light and dark modes.", flush=True)
    click("#advanced summary")
    yes("el('advanced').open && el('width').disabled")
    click("#advanced summary")
    for w, h in [(320, 640), (390, 844), (821, 744), (1280, 740)]:
        size(w, h)
        yes("document.documentElement.scrollWidth<=innerWidth")
        if w <= 390:
            click("#sound")
            yes("el('sheet').open && el('sheet').scrollWidth<=el('sheet').clientWidth")
            click("#sheet .close")
            yes("document.activeElement===el('sound')")
            # The close event arrives after the browser restores focus. Moving
            # straight to DSE must leave Space on its switch.
            click("#sound")
            js("""
                window.afterClose = '';
                el('sheet').addEventListener('close', () => {
                  window.afterClose = document.activeElement.id;
                }, {once:true});
                el('sheet').close();
                el('power').focus();
            """)
            yes("window.afterClose==='power'")
    size(1420, 970)
    click("#import")
    setval("#text", "Filter: ON PK Fc 1000 Hz Gain 6 dB Q 1")
    click("#preview")
    yes("el('choice').value==='auto'")
    click("#apply")
    yes("el('trim').disabled && el('trim-value').textContent==='−6 dB'")
    click("#manual")
    yes("!el('trim').disabled && el('trim').value==='-6'")
    setval("#trim", -12)
    click("#import")
    setval("#text", "Preamp: -2 dB\nBadLine")
    click("#preview")
    yes("el('apply').disabled && el('eq-error').textContent.includes('Line 2')")
    setval("#text", "Preamp: 3 dB\nFilter: ON PK Fc 120 Hz Gain 3 dB Q 1")
    click("#preview")
    yes("!el('review').hidden && !el('choice').querySelector('[value=import]')")
    click("#apply")
    yes("el('trim').value==='-12' && el('bands-state').textContent==='1 on'")
    click("#bands")
    click("#power")
    click("#reset")
    yes(
        "el('state').textContent==='DSE On · Spatial' && el('trim').value==='-12' && el('bands-state').textContent==='Bypassed'"
    )
    print(
        "Phone, desktop, EQ import, trim hold, reset and band bypass passed.",
        flush=True,
    )
    for file, word in [
        ("1.wav", "one channel"),
        ("6.wav", "6 channels"),
        ("invalid.wav", "read"),
    ]:
        load(file)
        yes("!el('issue').hidden && el('issue').textContent.includes('" + word + "')")
    # No HTTP traffic is needed to play a second local file.
    d.execute_cdp_cmd("Network.enable", {})
    d.execute_cdp_cmd(
        "Network.emulateNetworkConditions",
        dict(offline=True, latency=0, downloadThroughput=-1, uploadThroughput=-1),
    )
    # Observe the master in this test only, leaving its normal connection intact.
    js("""
        const gain = AudioContext.prototype.createGain;
        AudioContext.prototype.createGain = function() {
          AudioContext.prototype.createGain = gain;
          const master = gain.call(this), split = this.createChannelSplitter(2);
          master.connect(split);
          const meters = [0,1].map(ch => {
            const a = this.createAnalyser();
            a.fftSize = 4096;
            split.connect(a,ch);
            return a;
          });
          window.levels = () => meters.map(a => {
            const data = new Float32Array(a.fftSize);
            a.getFloatTimeDomainData(data);
            return Math.sqrt(data.reduce((sum,x)=>sum+x*x,0)/data.length);
          });
          return master;
        };
    """)
    load("left.wav")
    yes("el('issue').hidden && !el('play').disabled && el('seek').max>10")
    click("#match")
    click("#play")
    yes("el('matching').textContent.startsWith('DSE ') && levels()[1]>.001")
    yes("el('seek').valueAsNumber>1.6")
    spatial = math.hypot(*js("return levels()"))
    click("#power")
    yes("el('state').textContent==='DSE Off' && el('power').ariaChecked==='false' && "
        "el('hint-bypass').ariaHidden==='false' && el('matching').textContent.startsWith('Bypass ')")
    yes("levels()[1]===0 && levels()[0]>.001")
    for mode in [5, 3]:
        click(f'[data-mode="{mode}"]')
        start = js("return el('seek').valueAsNumber")
        yes(f"el('seek').valueAsNumber>{start + .25}")
        yes("el('state').textContent==='DSE Off' && el('matching').textContent==='Measuring…'")
        left, right = js("return levels()")
        assert right == 0 and abs(20 * math.log10(left / spatial)) < .2, (left, right, spatial)
    yes("el('matching').textContent.startsWith('Bypass ')")
    click("#power")
    yes("el('state').textContent==='DSE On · Spatial' && el('power').ariaChecked==='true' && "
        "levels()[1]>.001 && el('matching').textContent.startsWith('DSE ')")
    click("#play")
    click("#reset")
    print("Spatial power and matched bypass verified at the master output.", flush=True)
    for ext in ["wav", "flac", "mp3", "m4a"]:
        load("2." + ext)
        yes(
            "el('issue').hidden && !el('seek').disabled && el('seek').max>5 && !el('play').disabled"
        )
        click("#play")
        yes(
            "el('play').title==='Pause' && el('seek').valueAsNumber>.15 && el('issue').hidden"
        )
        if ext == "mp3":
            yes(
                "el('cover').hidden && !el('art').hidden && "
                "el('art').currentSrc.startsWith('blob:') && el('art').naturalWidth===32 && "
                "el('art').alt==='Cover for Test signal'"
            )
        else:
            yes(default_cover)
        if ext == "wav":
            click("#power")
            yes("el('state').textContent.startsWith('DSE Off')")
            click("#power")
            click('[data-mode="4"]')
            yes("el('state').textContent==='DSE On · Studio' && el('pending').hidden")
            yes("el('hint-4').ariaHidden==='false' && el('hint-3').ariaHidden==='true'")
            click('[data-mode="5"]')
            yes(
                "el('state').textContent==='DSE On · No room' && el('pending').hidden"
            )
            click("#reset")
            click("#match")
            yes("el('matching').textContent.includes('dB')")
            setval("#seek", 3.4)
            js("el('seek').dispatchEvent(new Event('change'))")
            yes("el('seek').valueAsNumber>3.55 && el('play').title==='Pause'")
        click("#play")
        yes(
            "el('play').title==='Play' && el('trim').value==='-12' && el('issue').hidden"
        )
        print("Local stereo " + ext + " played offline.", flush=True)
    setval("#seek", 5.65)
    js("el('seek').dispatchEvent(new Event('change'))")
    yes("!el('play').disabled")
    click("#play")
    yes("el('play').title==='Play' && el('seek').valueAsNumber>5.8")
    click("#play")
    yes(
        "el('play').title==='Pause' && el('seek').valueAsNumber<2 && el('seek').valueAsNumber>.1"
    )
    click("#play")
    yes("!localStorage.length && !sessionStorage.length")
    print(
        "Seek, room switches, level matching, end, replay and storage checks passed.",
        flush=True,
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--published", action="store_true", help="Check the deployed static Pages build"
    )
    args = parser.parse_args()
    origin = (
        contextlib.nullcontext("https://diamondbond.github.io/dse/")
        if args.published
        else server()
    )
    with origin as url, tempfile.TemporaryDirectory() as temp, Driver() as d:
        signals(Path(temp))
        run(d, url, Path(temp))
        d.execute_cdp_cmd(
            "Network.emulateNetworkConditions",
            dict(offline=False, latency=0, downloadThroughput=-1, uploadThroughput=-1),
        )
        probes(d, url)
