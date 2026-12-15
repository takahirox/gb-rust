use gb_core::{MODELS, Machine, sha};
use std::{collections::BTreeMap, env, fs, io::Write};

fn hex(data: &[u8]) -> String {
    data.iter().map(|b| format!("{b:02x}")).collect()
}
fn run() -> Result<(), Box<dyn std::error::Error>> {
    let mut args = env::args().skip(1);
    let rom=args.next().ok_or("Usage: gb-runner ROM [--model auto|dmg|cgb|sgb|sgb2|agb] [--frames N | --cycles DOTS] [--input replay.txt]")?;
    let mut opts = BTreeMap::new();
    while let Some(k) = args.next() {
        if !matches!(
            k.as_str(),
            "--model"
                | "--boot"
                | "--frames"
                | "--cycles"
                | "--input"
                | "--state-in"
                | "--state-out"
                | "--save-in"
                | "--save-out"
                | "--video"
                | "--audio"
                | "--peer"
                | "--now"
                | "--expect"
                | "--serial"
                | "--expect-serial"
                | "--expect-regs"
                | "--dump"
                | "--expect-save"
                | "--checkpoints"
        ) {
            return Err(format!("Unknown option {k}").into());
        }
        opts.insert(k, args.next().ok_or("Option needs value")?);
    }
    let opt = |s: &str| opts.get(s).map(String::as_str);
    let model = MODELS
        .into_iter()
        .find(|m| format!("{m:?}").eq_ignore_ascii_case(opt("--model").unwrap_or("auto")))
        .ok_or("Invalid model")?;
    if opt("--cycles").is_some() && opt("--frames").is_some() {
        return Err("Choose frames or cycles".into());
    }
    if opt("--state-in").is_some() && opt("--save-in").is_some() {
        return Err("A state already includes save data".into());
    }
    let boot = opt("--boot").map(fs::read).transpose()?;
    if boot.as_ref().is_some_and(Vec::is_empty) {
        return Err("Empty boot ROM".into());
    }
    let mut m = Machine::new(fs::read(rom)?, model, boot.unwrap_or_default())?;
    let now = opt("--now").unwrap_or("0").parse()?;
    if let Some(f) = opt("--save-in") {
        m.cart.load(&fs::read(f)?, now)?
    }
    if let Some(f) = opt("--state-in") {
        m.restore(&fs::read(f)?)?
    }
    if let Some(b) = opt("--peer") {
        m.peer = u8::from_str_radix(b, 16)?
    }
    let mut replay = BTreeMap::new();
    if let Some(f) = opt("--input") {
        for line in fs::read_to_string(f)?.lines() {
            let mut parts = line.split_whitespace();
            let n = parts.next().ok_or("Missing frame")?.parse::<u64>()?;
            let mut pads = [0; 4];
            for (i, s) in parts.enumerate() {
                *pads.get_mut(i).ok_or("Too many players")? = u8::from_str_radix(s, 16)?
            }
            replay.insert(n, pads);
        }
    }
    let mut pcm = opt("--audio").map(fs::File::create).transpose()?;
    let mut log = opt("--checkpoints").map(fs::File::create).transpose()?;
    let mut pads = [0; 4];
    let mut peak = 0;
    let cycles = opt("--cycles").map(str::parse::<u64>).transpose()?;
    let start = m.dots;
    let frames = if let Some(n) = cycles {
        n.div_ceil(gb_core::DOTS)
    } else {
        opt("--frames").unwrap_or("60").parse()?
    };
    for i in 0..frames {
        if let Some(&buttons) = replay.get(&i) {
            pads = buttons
        }
        if let Some(n) = cycles {
            m.buttons(pads);
            m.audio.clear();
            while m.dots - start < n.min((i + 1) * gb_core::DOTS) {
                m.step()
            }
        } else {
            m.frame(pads)
        }
        if let Some(f) = &mut pcm {
            f.write_all(
                &m.audio
                    .iter()
                    .flat_map(|v| v.to_le_bytes())
                    .collect::<Vec<_>>(),
            )?
        }
        peak = peak.max(m.audio.iter().map(|v| v.unsigned_abs()).max().unwrap_or(0));
        if let Some(f) = &mut log {
            writeln!(f, "{i} {} {}", m.dots, hex(&sha(&m.video(true, false))))?
        }
    }
    if let Some(f) = opt("--dump") {
        fs::write(f, (0..=65535).map(|a| m.peek(a)).collect::<Vec<_>>())?
    }
    let video = m.video(true, false);
    let hash = hex(&sha(&video));
    let save = m.cart.save(now);
    for (flag, data) in [
        ("--save-out", &save),
        ("--video", &video),
        ("--serial", &m.serial),
    ] {
        if let Some(f) = opt(flag) {
            fs::write(f, data)?
        }
    }
    if let Some(f) = opt("--state-out") {
        fs::write(f, m.snapshot())?
    }
    let regs = hex(&m.cpu.r[..6]);
    println!(
        "rom={} model={:?} color={} players={} dots={} pc={:04x} regs={} peak={} video={} save={} ram_status={:02x}{:02x}{:02x}{:02x}",
        hex(&m.cart.hash),
        m.model,
        m.color(),
        m.players(),
        m.dots,
        m.cpu.pc,
        regs,
        peak,
        hash,
        hex(&sha(&save)),
        m.peek(0xa000),
        m.peek(0xa001),
        m.peek(0xa002),
        m.peek(0xa003)
    );
    println!(
        "serial={}",
        String::from_utf8_lossy(&m.serial[..m.serial.len().min(512)]).escape_default()
    );
    for (key, actual) in [
        ("--expect", hash),
        ("--expect-regs", regs),
        ("--expect-save", hex(&sha(&save))),
    ] {
        if opt(key).is_some_and(|v| v != actual) {
            return Err(format!("{key} mismatch").into());
        }
    }
    if opt("--expect-serial").is_some_and(|v| !String::from_utf8_lossy(&m.serial).contains(v)) {
        return Err("Missing serial marker".into());
    }
    Ok(())
}
fn main() {
    if let Err(e) = run() {
        eprintln!("{e}");
        std::process::exit(1)
    }
}
