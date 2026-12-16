use super::*;

fn rom(size: u8, kind: u8, ram: u8, cgb: u8) -> Vec<u8> {
    let mut bytes = vec![0; 32768 << size];
    for (i, b) in bytes.chunks_mut(16384).enumerate() {
        b[0] = i as u8;
        b[1] = (i >> 8) as u8
    }
    bytes[323] = cgb;
    bytes[327..330].copy_from_slice(&[kind, size, ram]);
    checksum(&mut bytes);
    bytes
}
fn checksum(bytes: &mut [u8]) {
    bytes[333] = bytes[308..333]
        .iter()
        .fold(0u8, |a, v| a.wrapping_sub(*v).wrapping_sub(1));
}
fn machine() -> Machine {
    Machine::new(rom(0, 0, 0, 0), Model::Dmg, vec![]).unwrap()
}
#[test]
fn decoder_and_alu_flags() {
    let mut m = machine();
    for op in 0..=255 {
        m.cpu = Cpu::post_boot(Model::Dmg, false, 1);
        m.cart.rom[256] = op;
        m.step();
        assert_eq!(
            m.cpu.locked,
            [
                0xd3, 0xdb, 0xdd, 0xe3, 0xe4, 0xeb, 0xec, 0xed, 0xf4, 0xfc, 0xfd
            ]
            .contains(&op)
        );
        m.cpu = Cpu::post_boot(Model::Dmg, false, 1);
        m.cart.rom[256..258].copy_from_slice(&[203, op]);
        let start = m.dots;
        m.step();
        assert_eq!(
            m.dots - start,
            if op & 7 != 6 {
                8
            } else if op >> 6 == 1 {
                12
            } else {
                16
            }
        );
        assert_eq!(m.cpu.r[6] & 15, 0)
    }
    m.cpu = Cpu::post_boot(Model::Dmg, false, 1);
    m.cart.rom[256..264].copy_from_slice(&[62, 255, 198, 1, 222, 0, 203, 127]);
    m.step();
    m.step();
    assert_eq!(&m.cpu.r[6..], &[176, 0]);
    m.step();
    assert_eq!(&m.cpu.r[6..], &[112, 255]);
    m.step();
    assert_eq!(m.cpu.r[6], 48)
}
#[test]
fn interrupt_delay_halt_bug_stop_and_keys() {
    let mut m = machine();
    m.io[255] = 1;
    m.cart.rom[256..260].copy_from_slice(&[118, 4, 251, 0]);
    m.step();
    m.step();
    m.step();
    assert_eq!(m.cpu.r[0], 2);
    m.step();
    assert!(!m.cpu.ime);
    m.step();
    assert!(m.cpu.ime);
    let before = m.dots;
    m.step();
    assert_eq!(m.dots - before, 20);
    assert_eq!(m.cpu.pc, 64);
    m.cart.rom[64] = 16;
    m.step();
    assert!(m.cpu.stopped);
    m.buttons([1, 0, 0, 0]);
    assert!(!m.cpu.stopped);
    assert_ne!(m.io[15] & 16, 0);
    assert_eq!(m.peek(0xff00) & 1, 0)
}
#[test]
fn timer_edges_reload_and_serial_peer() {
    let mut m = machine();
    m.div = 8;
    m.io[7] = 5;
    m.io[5] = 255;
    m.io[6] = 42;
    m.reset_div();
    assert_eq!(m.io[5], 0);
    m.cycle();
    assert_eq!(m.io[5], 42);
    assert_ne!(m.io[15] & 4, 0);
    m.poke_cpu(0xff05, 3);
    assert_eq!(m.io[5], 42);
    m.poke_cpu(0xff01, 123);
    m.serial_count = 0;
    m.peer = 0x5a;
    m.poke_cpu(0xff02, 129);
    for _ in 0..1023 {
        m.cycle()
    }
    assert!(m.serial.is_empty());
    m.cycle();
    assert_eq!(m.serial, [123]);
    assert_eq!(m.io[1], 90);
    assert_ne!(m.io[15] & 8, 0);
    m.poke_cpu(0xff02, 128);
    for i in 0..8 {
        m.link_bit(i & 1);
    }
    assert_eq!(m.io[1], 85)
}
#[test]
fn color_bus_dma_and_speed() {
    let mut m = Machine::new(rom(0, 0, 0, 192), Model::Auto, vec![]).unwrap();
    m.poke_cpu(0xff40, 0);
    m.poke_cpu(0xff70, 3);
    m.poke_cpu(0xd000, 55);
    assert_eq!(m.peek(0xf000), 55);
    m.poke_cpu(0xff70, 2);
    assert_eq!(m.peek(0xd000), 0);
    m.poke_cpu(0xc000, 9);
    m.poke_cpu(0xff46, 192);
    m.cycle();
    m.cycle();
    assert_eq!(m.peek_cpu(0xc000), 255);
    for _ in 0..160 {
        m.cycle()
    }
    assert_eq!(m.peek(0xfe00), 9);
    m.poke_cpu(0xff4f, 1);
    m.poke_cpu(0xff51, 192);
    m.poke_cpu(0xff55, 0);
    assert_eq!(m.peek(0x8000), 9);
    assert_eq!(m.stall, 32);
    m.poke_cpu(0xff4f, 0);
    assert_eq!(m.peek(0x8000), 0);
    m.poke_cpu(0xff51, 192);
    m.poke_cpu(0xff52, 0);
    m.poke_cpu(0xff40, 145);
    m.poke_cpu(0xff55, 128);
    for _ in 0..72 {
        m.cycle()
    }
    assert_eq!(m.peek(0x8010), 9);
    assert_eq!(m.io[85], 255);
    m.cart.rom[256] = 16;
    m.poke_cpu(0xff4d, 1);
    m.step();
    assert_eq!(m.peek(0xff4d), 254);
    let d = m.dots;
    m.cycle();
    assert_eq!(m.dots - d, 2)
}
#[test]
fn speed_switch_pauses_divider_for_2050_machine_cycles() {
    let mut m = Machine::new(rom(0, 0, 0, 192), Model::Cgb, vec![]).unwrap();
    // STOP, LDH A,(DIV), NOP, then repeat in the opposite direction.
    m.cart.rom[256..266].copy_from_slice(&[0x10, 0, 0xf0, 4, 0].repeat(2));
    m.poke_cpu(0xff04, 0);
    m.poke_cpu(0xff07, 5); // TIMA increments every 16 CPU clocks.
    for (key1, dots) in [(0xfe, 2), (0x7e, 4)] {
        m.poke_cpu(0xff4d, 1);
        m.step();
        assert_eq!(m.peek(0xff4d), key1);
        let pc = m.cpu.pc;
        let start = m.dots;
        let tima = m.peek(0xff05);
        for i in 0..2050 {
            if i == 1024 {
                let state = m.snapshot();
                m.step();
                m.restore(&state).unwrap();
            }
            m.step();
            assert_eq!(m.cpu.pc, pc);
            assert_eq!(m.div, 0);
            assert_eq!(m.peek(0xff05), tima);
        }
        assert_eq!(m.dots - start, 2050 * dots);
        m.step();
        assert_eq!(m.cpu.r[7], 0);
        assert_eq!(m.div, 12);
        m.step();
        assert_eq!(m.peek(0xff05), tima + 1);
    }
}

fn start_hblank_dma() -> Machine {
    let mut m = Machine::new(rom(0, 0, 0, 192), Model::Cgb, vec![]).unwrap();
    m.poke_cpu(0xc000, 0x42);
    m.poke_cpu(0xff51, 0xc0);
    // Enter mode 2 on line 1 so no block is copied immediately.
    for _ in 0..113 {
        m.cycle();
    }
    assert_eq!(m.peek(0xff41) & 3, 2);
    m.poke_cpu(0xff55, 0x83);
    assert_eq!(m.peek(0xff55), 3);
    m
}

#[test]
fn cancelling_hblank_dma_before_the_first_block_stops_the_transfer() {
    let mut m = start_hblank_dma();
    m.poke_cpu(0xff55, 0x17);
    assert_eq!(m.peek(0xff55), 0x97);
    for _ in 0..114 {
        m.cycle();
    }
    assert_eq!(m.peek(0x8000), 0);
}

#[test]
fn cancelling_hblank_dma_after_one_block_with_lcd_off_or_in_mode_zero() {
    for lcd_on in [false, true] {
        let mut m = Machine::new(rom(0, 0, 0, 192), Model::Cgb, vec![]).unwrap();
        if lcd_on {
            // Start during HBlank on line 1, after the initial LCD startup line.
            for _ in 0..190 {
                m.cycle();
            }
            assert_eq!(m.peek(0xff44), 1);
        } else {
            m.poke_cpu(0xff40, 0);
        }
        assert_eq!(m.peek(0xff41) & 3, 0);
        m.poke_cpu(0xc000, 0x42);
        m.poke_cpu(0xc010, 0x43);
        m.poke_cpu(0xff51, 0xc0);
        m.poke_cpu(0xff55, 0x83);
        assert_eq!(m.peek(0xff55), 0x02);
        m.poke_cpu(0xff55, 0);
        assert_eq!(m.peek(0xff55), 0x80);
        for _ in 0..114 {
            m.cycle();
        }
        assert_eq!(m.peek(0x8000), 0x42);
        assert_eq!(m.peek(0x8010), 0);
    }
}

#[test]
fn hblank_dma_waits_for_halt_to_end() {
    let mut m = start_hblank_dma();
    m.cart.rom[256] = 0x76;
    for _ in 0..4 * 114 {
        m.step();
    }
    assert!(m.cpu.halted);
    assert_eq!(m.peek(0x8000), 0);
    assert_eq!(m.peek(0xff55), 3);
    m.poke_cpu(0xffff, 1);
    m.poke_cpu(0xff0f, 1);
    for _ in 0..4 * 114 {
        m.step();
    }
    assert!(!m.cpu.halted);
    assert_eq!(m.peek(0x8000), 0x42);
    assert_eq!(m.peek(0xff55), 0xff);
}

#[test]
fn stat_write_pulses_only_on_monochrome_hardware() {
    let mut game = rom(0, 0, 0, 0);
    game[0x100..0x102].copy_from_slice(&[0xe0, 0x41]); // LDH (STAT), A
    for model in [Model::Dmg, Model::Sgb, Model::Sgb2, Model::Cgb, Model::Agb] {
        let mut m = Machine::new(game.clone(), model, vec![]).unwrap();
        for _ in 0..145 * 114 {
            m.cycle();
        }
        assert_eq!(m.peek(0xff44), 145);
        m.poke_cpu(0xff0f, 0);
        m.cpu.r[7] = 0;
        m.step();
        assert_eq!(m.peek(0xff41), 0x81);
        assert_eq!(m.peek(0xff0f) & 2 != 0, !model.advanced(), "{model:?}");
    }
}

#[test]
fn vblank_oam_pulse_shares_the_stat_line() {
    for model in [Model::Dmg, Model::Cgb] {
        for enables in [0x38, 0x20, 0x30] {
            let mut m = Machine::new(rom(0, 0, 0, 0), model, vec![]).unwrap();
            m.poke_cpu(0xff41, enables);
            for _ in 0..143 * 114 + 100 {
                m.cycle();
            }
            assert_eq!((m.peek(0xff44), m.ppu.mode), (143, 0));
            m.poke_cpu(0xff0f, 0);
            for _ in 0..12 {
                m.cycle();
            }
            // Acknowledge any early CGB pulse before mode 1 takes over.
            let pulse = if enables == 0x38 { 0 } else { 2 };
            let (early, late) = if model == Model::Cgb {
                (pulse, 0)
            } else {
                (0, pulse)
            };
            assert_eq!(m.peek(0xff0f) & 3, early, "{model:?} {enables:#x}");
            m.poke_cpu(0xff0f, 0);
            m.cycle();
            assert_eq!((m.peek(0xff44), m.ppu.mode), (144, 1));
            assert_eq!(m.peek(0xff0f) & 3, 1 | late, "{model:?} {enables:#x}");
        }
    }
}

#[test]
fn audio_channels_and_lcd() {
    let mut m = machine();
    for (i, v) in [
        (38, 0),
        (38, 128),
        (36, 119),
        (37, 240),
        (18, 242),
        (20, 128),
        (23, 242),
        (25, 128),
        (26, 128),
        (28, 32),
        (30, 128),
        (33, 242),
        (35, 128),
    ] {
        m.poke_cpu(0xff00 + i, v)
    }
    assert_eq!(m.peek(0xff26), 255);
    for _ in 0..22 {
        m.cycle()
    }
    assert_eq!(m.ppu.mode, 3);
    assert_eq!(m.peek_cpu(0x8000), 255);
    m.frame([0; 4]);
    assert!(m.audio.as_chunks::<2>().0.iter().any(|v| v[0] != 0));
    assert!(m.audio.as_chunks::<2>().0.iter().all(|v| v[1] == 0));
    assert_ne!(m.io[15] & 1, 0);
    assert_eq!(m.video(false, false).len(), 92160);
    m.poke_cpu(0xff26, 0);
    m.frame([0; 4]);
    assert!(m.audio[32 * 2..].iter().all(|v| *v == 0))
}
#[test]
fn mapper_boundaries_and_rumble() {
    for (t, size, ram, bank, sel) in [
        (3, 4, 3, 31, 3),
        (6, 3, 0, 15, 0),
        (16, 7, 5, 255, 7),
        (27, 8, 4, 511, 15),
        (30, 3, 5, 15, 15),
        (255, 3, 3, 15, 3),
    ] {
        let mut c = Cart::new(rom(size, t, ram, 0)).unwrap();
        c.write(0, 10);
        c.write(0x2100, bank as u8);
        if t == 27 {
            c.write(0x3000, 1)
        }
        assert_eq!(c.read(0x4000), bank as u8);
        assert_eq!(c.read(0x4001), ((bank as u16) >> 8) as u8);
        c.write(0x4000, sel);
        c.write(0x6000, 1);
        c.write(0xa000, 7);
        assert_eq!(c.rumble, t == 30);
        if t == 6 {
            assert_eq!(c.read(0xa200), 247)
        } else {
            assert_eq!(c.read(0xa000), 7);
            c.write(0x4000, 0);
            assert_eq!(c.read(0xa000), 0);
            c.write(0x4000, sel);
            assert_eq!(c.read(0xa000), 7)
        }
        c.write(0, if t == 255 { 14 } else { 0 });
        assert_eq!(c.read(0xa000), if t == 255 { 192 } else { 255 })
    }
    for size in [5, 6] {
        assert!(Cart::new(rom(size, 3, 3, 0)).is_err());
        let mut large = Cart::new(rom(size, 3, 2, 0)).unwrap();
        large.write(0, 10);
        large.write(0x2000, 31);
        large.write(0x6000, 1);
        large.write(0xa000, 7);
        large.write(0x4000, 3);
        assert_eq!(large.read(0x4000), (2 << size) - 1);
        assert_eq!(large.read(0xa000), 7);
        assert_eq!(large.save(0).len(), 8192);
    }
    let mut invalid = rom(5, 3, 3, 0);
    invalid.copy_within(256..336, 0x40100);
    assert!(Cart::new(invalid).is_err());
    let mut r = rom(5, 3, 2, 0);
    r.copy_within(256..336, 0x40100);
    let mut multi = Cart::new(r).unwrap();
    multi.write(0x4000, 2);
    multi.write(0x6000, 1);
    assert_eq!(multi.read(0), 32);
    assert_eq!(multi.read(0x4000), 33);
    assert!(Cart::new(rom(0, 0x20, 0, 0)).is_err());
    assert!(Cart::new(rom(4, 6, 0, 0)).is_err());
}
#[test]
fn clock_latch_overflow_halt_elapsed() {
    let cartridge = rom(1, 16, 2, 0);
    let mut c = Cart::new(cartridge.clone()).unwrap();
    c.write(0, 10);
    for (i, v) in [59, 59, 23, 255, 1].into_iter().enumerate() {
        c.write(0x4000, 8 + i as u8);
        c.write(0xa000, v)
    }
    c.write(0x6000, 0);
    c.write(0x6000, 1);
    c.advance(2);
    assert_eq!(c.read(0xa000), 1);
    c.write(0x6000, 0);
    c.write(0x6000, 1);
    assert_eq!(c.read(0xa000), 128);
    let mut other = Cart::new(cartridge).unwrap();
    other.load(&c.save(100), 111).unwrap();
    other.write(0, 10);
    other.write(0x4000, 8);
    assert_eq!(other.read(0xa000), 12);
    other.write(0x4000, 12);
    other.write(0xa000, 64);
    other.advance(600);
    other.write(0x4000, 9);
    assert_eq!(other.read(0xa000), 0);
    assert!(other.load(&[0; 8192], 1).is_err())
}
#[test]
fn boot_mapping_and_state_identity() {
    let r = rom(0, 0, 0, 192);
    assert!(Machine::new(r.clone(), Model::Dmg, vec![]).is_err());
    let mut m = Machine::new(r.clone(), Model::Agb, vec![123; 2304]).unwrap();
    assert_eq!(m.peek(0), 123);
    assert_eq!(m.peek(256), 0);
    assert_eq!(m.peek(512), 123);
    m.poke_cpu(0xff50, 1);
    assert_eq!(m.peek(512), 0);
    let state = m.snapshot();
    for (model, boot) in [
        (Model::Agb, vec![]),
        (Model::Cgb, vec![123; 2304]),
        (Model::Agb, vec![0; 2304]),
    ] {
        let mut other = Machine::new(r.clone(), model, boot).unwrap();
        let before = other.snapshot();
        assert!(other.restore(&state).is_err());
        assert_eq!(before, other.snapshot())
    }
    assert!(m.restore(&state[..state.len() - 1]).is_err());
    let mut n = machine();
    n.frame([3, 0, 0, 0]);
    let old = n.snapshot();
    n.frame([7, 0, 0, 0]);
    let expected = n.snapshot();
    let pcm = n.audio.clone();
    n.restore(&old).unwrap();
    n.frame([7, 0, 0, 0]);
    assert_eq!(n.audio, pcm);
    assert_eq!(sha(&n.snapshot()), sha(&expected))
}
#[test]
fn firmware_selects_and_locks_mode_on_the_same_dual_cartridge() {
    let mut game = rom(0, 0, 0, 0x80);
    game[0x100] = 0x76; // HALT
    for model in [Model::Cgb, Model::Agb] {
        for (sys, native, key1) in [(0x04, false, 0xff), (0x80, true, 0x7e)] {
            let mut boot = vec![0; 2304];
            boot[..4].copy_from_slice(&[0x3e, sys, 0xe0, 0x4c]);
            boot[0xfc..0x100].copy_from_slice(&[0x3e, 1, 0xe0, 0x50]);
            let start = || Machine::new(game.clone(), model, boot.clone()).unwrap();
            let mut m = start();
            m.step();
            m.step();
            let pending = m.snapshot();
            m.frame([0; 4]);
            assert!(!m.mapped);
            assert_eq!((m.color(), m.peek(0xff4d)), (native, key1));
            let locked = m.snapshot();
            let mut restored = start();
            restored.restore(&locked).unwrap();
            restored.poke_cpu(0xff4c, sys ^ 4);
            assert_eq!((restored.color(), restored.peek(0xff4d)), (native, key1));
            restored.restore(&pending).unwrap();
            restored.poke_cpu(0xff50, 1);
            assert_eq!(restored.color(), native);
        }
    }
}

#[test]
fn compatibility_palettes_survive_firmware_handoff_and_restore() {
    let mut boot = vec![];
    let mut write = |port, value| boot.extend([0x3e, value, 0xe0, port]); // LD A,d8 / LDH
    write(0x4c, 4); // DMG compatibility
    // Only the shade selected by each monochrome register has a color.
    for (index, offset, color) in [(0x68, 4, 0x001fu16), (0x6a, 6, 0x03e0), (0x6a, 8, 0x7c00)] {
        write(index, 0x80 | offset);
        for byte in color.to_le_bytes() {
            write(index + 1, byte);
        }
    }
    boot.resize(2304, 0);
    boot[0xfc..0x100].copy_from_slice(&[0x3e, 1, 0xe0, 0x50]);
    let mut game = rom(0, 0, 0, 0);
    game[0x100] = 0x76; // HALT
    let draw = |m: &mut Machine| {
        m.poke_cpu(0xff40, 0);
        m.poke_cpu(0x8000, 0xff); // Color index 1 on the first row of tile 0.
        m.ppu.oam[..8].copy_from_slice(&[16, 16, 0, 0, 16, 24, 0, 0x10]);
        m.poke_cpu(0xff47, 2 << 2);
        m.poke_cpu(0xff48, 3 << 2);
        m.poke_cpu(0xff49, 0);
        m.poke_cpu(0xff40, 0x93);
        m.frame([0; 4]);
    };
    for model in [Model::Cgb, Model::Agb] {
        let mut m = Machine::new(game.clone(), model, boot.clone()).unwrap();
        m.frame([0; 4]);
        assert!(!m.mapped && !m.color());
        draw(&mut m);
        let image = m.video(false, false);
        assert_eq!(&image[..4], &[255, 0, 0, 255]); // BG
        assert_eq!(&image[32..36], &[0, 255, 0, 255]); // OBJ 0
        assert_eq!(&image[64..68], &[0, 0, 255, 255]); // OBJ 1
        let mut restored = Machine::new(game.clone(), model, boot.clone()).unwrap();
        restored.restore(&m.snapshot()).unwrap();
        assert!(restored.video(false, true) == image);
        restored.frame([0; 4]);
        assert!(restored.video(false, false) == image);

        let mut bootless = Machine::new(game.clone(), model, vec![]).unwrap();
        draw(&mut bootless);
        assert_eq!(&bootless.video(false, false)[..4], &[85, 85, 85, 255]);
        assert_eq!(&bootless.video(false, true)[..4], &[55, 98, 74, 255]);
    }
}

fn sgb_rom(flag: u8, licensee: u8) -> Vec<u8> {
    let mut r = rom(0, 0, 0, 0);
    r[256] = 0x76; // HALT while the LCD runs.
    r[0x146] = flag;
    r[0x14b] = licensee;
    checksum(&mut r);
    r
}
fn sgb_packet(mut pulse: impl FnMut(u8), op: u8, args: &[u8]) {
    let mut bytes = [0; 16];
    bytes[0] = op * 8 + 1;
    bytes[1..1 + args.len()].copy_from_slice(args);
    sgb_data(&mut pulse, &bytes);
    pulse(32);
    pulse(48);
}
fn sgb_data(mut pulse: impl FnMut(u8), bytes: &[u8; 16]) {
    pulse(0);
    pulse(48);
    for b in bytes {
        for i in 0..8 {
            pulse(if b & (1 << i) == 0 { 32 } else { 16 });
            pulse(48)
        }
    }
}

#[test]
fn sgb_restart_discards_unterminated_data_but_keeps_stopped_packets() {
    let mut m = Machine::new(sgb_rom(3, 0x33), Model::Sgb, vec![]).unwrap();
    for _ in 0..16 {
        sgb_data(|v| m.poke_cpu(0xff00, v), &[0; 16]);
    }
    m.restore(&m.snapshot()).unwrap();
    sgb_packet(|v| m.poke_cpu(0xff00, v), 17, &[1]);
    assert_eq!(m.players(), 2);

    // PAL01 gives palette 1 a distinct shade 1. Only the last byte of
    // this seven-packet ATTR_LIN assigns that palette to column 1.
    sgb_packet(|v| m.poke_cpu(0xff00, v), 0, &[0, 0, 0, 0, 0, 0, 0, 0, 31]);
    let mut lines = [0; 112];
    lines[0] = 5 << 3 | 7;
    lines[1] = 110;
    lines[111] = 0x21;
    for packet in lines.as_chunks::<16>().0 {
        sgb_data(|v| m.poke_cpu(0xff00, v), packet);
        m.restore(&m.snapshot()).unwrap();
        m.poke_cpu(0xff00, 32);
        m.poke_cpu(0xff00, 48);
    }
    assert_eq!(m.adapter.as_mut().unwrap().pixel(8, 0, 1), Some(31));
}

#[test]
fn sgb_commands_require_both_header_fields() {
    for (flag, licensee, enhanced) in [(3, 0, false), (0, 0x33, false), (3, 0x33, true)] {
        let r = sgb_rom(flag, licensee);
        let auto = Machine::new(r.clone(), Model::Auto, vec![]).unwrap();
        assert_eq!(auto.model, if enhanced { Model::Sgb } else { Model::Dmg });
        for model in [Model::Sgb, Model::Sgb2] {
            let mut m = Machine::new(r.clone(), model, vec![]).unwrap();
            sgb_packet(|v| m.poke_cpu(0xff00, v), 17, &[1]); // MLT_REQ
            sgb_packet(|v| m.poke_cpu(0xff00, v), 0, &[31]); // PAL01
            assert_eq!(m.players(), if enhanced { 2 } else { 1 });
            let border = m.video(true, false);
            assert_eq!(border.len(), 256 * 224 * 4);
            assert_eq!(
                &border[..4],
                if enhanced {
                    &[255, 0, 0, 255]
                } else {
                    &[255; 4]
                }
            );
        }
    }
}

#[test]
fn sgb_transferred_palettes_share_the_backdrop() {
    for model in [Model::Sgb, Model::Sgb2] {
        let mut m = Machine::new(sgb_rom(3, 0x33), model, vec![]).unwrap();
        m.poke_cpu(0xff40, 0);
        m.poke_cpu(0xff47, 0xe4);
        // Tile zero carries two palettes. Their first entries are red and green.
        m.ppu.vram[..16].copy_from_slice(&[31, 0, 0, 0, 0, 0, 0, 0, 0xe0, 3, 0, 0x7c, 0, 0, 0, 0]);
        sgb_packet(|v| m.poke_cpu(0xff00, v), 11, &[]); // PAL_TRN
        m.poke_cpu(0xff40, 0x91);
        m.frame([0; 4]);
        sgb_packet(|v| m.poke_cpu(0xff00, v), 10, &[0, 0, 1]); // PAL_SET
        sgb_packet(|v| m.poke_cpu(0xff00, v), 5, &[1, 0x21]); // ATTR_LIN, column 1
        m.ppu.vram[..16].fill(0);
        m.ppu.vram[0] = 0x40; // Shade 1 at x=1 within every tile.
        m.frame([0; 4]);
        let red = [255, 0, 0, 255];
        let image = m.video(false, false);
        for x in [0, 8, 16] {
            assert_eq!(&image[4 * x..4 * x + 4], &red);
        }
        assert_eq!(&image[36..40], &[0, 0, 255, 255]); // Palette 1 still supplies blue.
        assert_eq!(&m.video(true, false)[..4], &red);
        sgb_packet(|v| m.poke_cpu(0xff00, v), 23, &[3]); // MASK_EN backdrop
        m.frame([0; 4]);
        assert_eq!(&m.video(false, false)[36..40], &red);
    }
}

#[test]
fn sgb_freeze_survives_lcd_shutdown_and_tile_transfer() {
    for model in [Model::Sgb, Model::Sgb2] {
        let mut m = Machine::new(sgb_rom(3, 0x33), model, vec![]).unwrap();
        m.frame([0; 4]);
        let white = m.video(false, false);
        assert!(white.iter().all(|&v| v == 255));
        assert_eq!(&m.video(true, false)[..4], &[255; 4]);
        sgb_packet(|v| m.poke_cpu(0xff00, v), 23, &[1]); // MASK_EN
        m.poke_cpu(0xff40, 0);
        assert!(m.video(false, false) == white);
        for addr in 0x8000..0x8010 {
            m.poke_cpu(addr, 0xff);
        }
        sgb_packet(|v| m.poke_cpu(0xff00, v), 19, &[0]); // CHR_TRN
        m.poke_cpu(0xff40, 0x91);
        m.frame([0; 4]);
        // The transferred tile changes the border while the game stays frozen.
        assert_eq!(&m.video(true, false)[..4], &[0, 0, 0, 255]);
        assert!(m.video(false, false) == white);
        sgb_packet(|v| m.poke_cpu(0xff00, v), 23, &[0]);
        m.frame([0; 4]);
        assert!(m.video(false, false) == [0, 0, 0, 255].repeat(160 * 144));
    }
}

#[test]
fn sgb_border_overlays_only_nonzero_pixels_in_the_game_window() {
    for model in [Model::Sgb, Model::Sgb2] {
        let mut m = Machine::new(sgb_rom(3, 0x33), model, vec![]).unwrap();
        m.poke_cpu(0xff47, 0xe4);
        for i in 0..256 {
            m.ppu.vram[0x1800 + i / 20 * 32 + i % 20] = i as u8;
        }
        m.ppu.vram[32] = 0x80; // Border tile 1 has one opaque pixel.
        sgb_packet(|v| m.poke_cpu(0xff00, v), 19, &[0]); // CHR_TRN
        m.frame([0; 4]);
        m.ppu.vram[..4096].fill(0);
        for entry in [0, 5 * 32 + 6] {
            m.ppu.vram[entry * 2..entry * 2 + 2].copy_from_slice(&[1, 0x10]);
        }
        m.ppu.vram[2050] = 31; // Palette 4, color 1 is red.
        sgb_packet(|v| m.poke_cpu(0xff00, v), 20, &[]); // PCT_TRN
        m.frame([0; 4]);
        m.ppu.vram[..2].fill(0xff); // Black game pixels behind the border.
        m.frame([0; 4]);
        let bordered = m.video(true, false);
        let start = (40 * 256 + 48) * 4;
        assert_eq!(&bordered[..8], &[255, 0, 0, 255, 255, 255, 255, 255]);
        assert_eq!(&bordered[start..start + 8], &[255, 0, 0, 255, 0, 0, 0, 255]);
        let game = m.video(false, false);
        assert_eq!(game.len(), 160 * 144 * 4);
        assert_eq!(&game[..8], &[0, 0, 0, 255, 0, 0, 0, 255]);
    }
}

#[test]
fn adapter_mask_and_border() {
    let mut s = sgb::Adapter::default();
    let mut data = vec![0; 4096];
    data[0] = 128;
    fn send(s: &mut sgb::Adapter, op: u8, arg: u8, data: &[u8]) {
        sgb_packet(|v| s.pulse(v), op, &[arg]);
        if op == 19 || op == 20 {
            for y in 0..104 {
                for x in 0..160 {
                    let a = (y / 8 * 20 + x / 8) * 16 + (y % 8) * 2;
                    if a >= 4096 {
                        break;
                    }
                    let bit = 7 - x % 8;
                    s.pixel(
                        x,
                        y,
                        ((data[a] >> bit) & 1) | (((data[a + 1] >> bit) & 1) << 1),
                    );
                }
            }
        }
    }
    send(&mut s, 19, 0, &data);
    data[0] = 0;
    data[2050] = 31;
    send(&mut s, 20, 0, &data);
    assert_eq!(s.composite(0, 0, None), 31);
    send(&mut s, 23, 1, &data);
    assert_eq!(s.pixel(0, 0, 1), None);
    send(&mut s, 23, 2, &data);
    assert_eq!(s.pixel(0, 0, 1), Some(0));
    send(&mut s, 17, 3, &data);
    assert_eq!(s.players, 4)
}
#[test]
fn tilt_and_serial_eeprom() {
    let mut c = Cart::new(rom(1, 34, 0, 128)).unwrap();
    c.write(0, 10);
    assert_eq!(c.read(0xa020), 255);
    c.write(0x4000, 64);
    c.set_tilt([112, -112]);
    c.write(0xa000, 85);
    c.write(0xa010, 170);
    assert_eq!(c.read(0xa020), 64);
    assert_eq!(c.read(0xaf33), 130);
    assert_eq!(c.read(0xa040), 96);
    fn bit(c: &mut Cart, b: u16) {
        let v = 128 | ((b as u8 & 1) << 1);
        c.write(0xa080, v);
        c.write(0xa080, v | 64)
    }
    fn command(c: &mut Cart, cmd: u16) {
        c.write(0xa080, 0);
        bit(c, 1);
        for i in (0..10).rev() {
            bit(c, cmd >> i)
        }
    }
    command(&mut c, 0xc0);
    command(&mut c, 0x101);
    for i in (0..16).rev() {
        bit(&mut c, 0xabcdu16 >> i)
    }
    assert_eq!(&c.save(0)[2..4], &[171, 205]);
    command(&mut c, 0x201);
    let mut value = 0;
    for _ in 0..16 {
        bit(&mut c, 0);
        value = value * 2 + (c.read(0xa080) & 1) as u32
    }
    assert_eq!(value, 0xabcd);
    command(&mut c, 0x301);
    assert_eq!(&c.save(0)[2..4], &[255, 255])
}
#[test]
fn invalid_and_special_media() {
    for kind in [0x0b, 0x0c, 0x0d, 0x20, 0xfc, 0xfd, 0xfe] {
        assert!(Cart::new(rom(0, kind, 0, 0)).is_err())
    }
    let mut bytes = rom(0, 0, 0, 0);
    bytes[309] ^= 1;
    assert!(Cart::new(bytes).is_err());
    let mut ir = Cart::new(rom(0, 255, 2, 0)).unwrap();
    ir.write(0, 14);
    ir.write(0xa000, 1);
    assert!(ir.ir_out);
    ir.ir_in = true;
    assert_eq!(ir.read(0xa000), 193)
}

fn pulse(model: Model, frequency: u16) -> Machine {
    let mut m = Machine::new(rom(0, 0, 0, 0), model, vec![]).unwrap();
    m.cpu.halted = true;
    for (addr, value) in [
        (0xff26, 0),
        (0xff26, 0x80),
        (0xff24, 0x77),
        (0xff25, 0x22),
        (0xff16, 0x80),
        (0xff17, 0xd0),
        (0xff18, frequency as u8),
        (0xff19, 0x80 | (frequency >> 8) as u8),
    ] {
        m.poke_cpu(addr, value);
    }
    m
}

fn measure_pulse(model: Model, frequency: u16) -> (Vec<f64>, f64) {
    let mut m = pulse(model, frequency);
    for _ in 0..10 {
        m.frame([0; 4]);
    }
    let mut left = Vec::new();
    for _ in 0..60 {
        m.frame([0; 4]);
        left.extend(m.audio.iter().step_by(2).map(|&v| f64::from(v)));
    }
    let count = |frames| frames * DOTS * 48000 / u64::from(model.hz());
    assert_eq!(left.len() as u64, count(70) - count(10));
    let mean = left.iter().sum::<f64>() / left.len() as f64;
    let power = left.iter().map(|v| (v - mean).powi(2)).sum::<f64>() / left.len() as f64;
    eprintln!("{model:?} {frequency:#x} RMS {:.3}", power.sqrt());
    (left, power.sqrt())
}

#[test]
fn ultrasonic_pulses_are_silent() {
    let mut worst = 0.0_f64;
    for model in [Model::Dmg, Model::Cgb] {
        for freq in [0x7ff, 0x7fe, 0x7fc] {
            worst = worst.max(measure_pulse(model, freq).1);
        }
    }
    assert!(worst <= 62.0, "peak ultrasonic RMS {worst}");
}

#[test]
fn audible_pulse_keeps_level_and_pitch() {
    for model in [Model::Dmg, Model::Cgb] {
        let (left, rms) = measure_pulse(model, 0x700);
        assert!((rms - 6240.0).abs() <= 6240.0 * 0.03);
        // In one second, the DFT bins are 1 Hz apart. By Parseval, if the
        // 512 Hz pair holds over half the power, no other bin can be stronger.
        let (mut re, mut im, mut energy) = (0.0, 0.0, 0.0);
        for (i, &v) in left[..48000].iter().enumerate() {
            let angle = std::f64::consts::TAU * 512.0 * i as f64 / 48000.0;
            re += v * angle.cos();
            im += v * angle.sin();
            energy += v * v;
        }
        assert!(2.0 * (re * re + im * im) > 0.5 * energy * 48000.0);
    }
}

#[test]
fn restore_mid_pulse_repeats_pcm() {
    let mut m = pulse(Model::Dmg, 0x700);
    m.frame([0; 4]);
    let state = m.snapshot();
    assert_eq!(&state[..8], b"GBSTATE\x02");
    let mut restored = machine();
    restored.restore(&state).unwrap();
    for _ in 0..3 {
        m.frame([0; 4]);
        restored.frame([0; 4]);
        assert_eq!(restored.audio, m.audio);
    }
}

#[test]
fn full_scale_mix_saturates_then_settles() {
    // Offset the edge relative to the sample clock so we catch both
    // the negative and the positive overshoot of the same rising step.
    for (delay, limit) in [(0, i16::MAX), (12, i16::MIN)] {
        let mut m = machine();
        m.cpu.halted = true;
        for _ in 0..delay {
            m.cycle();
        }
        // Align the first high pulse and wave samples with the 15th noise
        // shift at dot 3724. The simultaneous step goes from -28800 to +28800.
        for (addr, value) in [
            (0xff26, 0),
            (0xff26, 0x80),
            (0xff24, 0x77),
            (0xff25, 0xff),
            (0xff11, 0xc0),
            (0xff12, 0xf0),
            (0xff13, 0x5f),
            (0xff14, 0x84),
            (0xff16, 0xc0),
            (0xff17, 0xf0),
            (0xff18, 0x5f),
            (0xff19, 0x84),
            (0xff30, 0xff),
            (0xff1a, 0x80),
            (0xff1c, 0x20),
            (0xff1d, 0xbd),
            (0xff1e, 0x80),
            (0xff21, 0xf0),
            (0xff22, 0x41),
            (0xff23, 0x80),
        ] {
            m.poke_cpu(addr, value);
        }
        m.frame([0; 4]);
        assert!(m.audio.as_chunks::<2>().0.contains(&[limit; 2]));
        m.poke_cpu(0xff26, 0);
        m.frame([0; 4]);
        assert!(m.audio[32 * 2..].iter().all(|v| *v == 0));
    }
}
