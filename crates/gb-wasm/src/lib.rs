//! Single-threaded ABI. JS copies inputs into a reserved buffer and copies outputs
//! before calling again. A staged machine cannot replace live play until commit.
use gb_core::{MODELS, Machine};
use std::cell::RefCell;

#[derive(Default)]
struct Player {
    live: Option<Machine>,
    stage: Option<Machine>,
    input: Vec<u8>,
    boot: Vec<u8>,
    out: Vec<u8>,
}
thread_local! {static PLAYER:RefCell<Player>=RefCell::default();}
#[unsafe(no_mangle)]
pub extern "C" fn reserve(n: usize) -> *mut u8 {
    PLAYER.with_borrow_mut(|p| {
        p.input.resize(n, 0);
        p.input.as_mut_ptr()
    })
}
#[unsafe(no_mangle)]
pub extern "C" fn output() -> *const u8 {
    PLAYER.with_borrow(|p| p.out.as_ptr())
}

impl Player {
    fn command(&mut self, op: u32, arg: u32, stage: bool) -> Result<(), String> {
        self.out.clear();
        match op {
            0 => self.boot = std::mem::take(&mut self.input),
            1 => {
                self.stage = Some(Machine::new(
                    std::mem::take(&mut self.input),
                    *MODELS.get(arg as usize).ok_or("Invalid model")?,
                    std::mem::take(&mut self.boot),
                )?)
            }
            2 => self.live = Some(self.stage.take().ok_or("No staged machine")?),
            _ => {
                let m = if stage {
                    &mut self.stage
                } else {
                    &mut self.live
                }
                .as_mut()
                .ok_or("Open a game first")?;
                match op {
                    3 => {
                        m.frame(arg.to_le_bytes());
                        self.out
                            .extend(m.audio.iter().flat_map(|v| v.to_le_bytes()))
                    }
                    4 => self.out = m.video(arg & 1 != 0, arg & 2 != 0),
                    5 => self.out = m.cart.save(arg.into()),
                    6 => m.cart.load(&self.input, arg.into())?,
                    7 => self.out = m.snapshot(),
                    8 => m.restore(&self.input)?,
                    9 => self.out.extend([
                        m.model as u8,
                        m.color() as u8,
                        m.cart.rtc as u8,
                        m.cart.rumble as u8,
                        m.players() as u8,
                    ]),
                    10 => m.cart.advance(arg.into()),
                    _ => return Err("Unknown operation".into()),
                }
            }
        }
        Ok(())
    }
}
#[unsafe(no_mangle)]
pub extern "C" fn command(op: u32, arg: u32, stage: bool) -> i32 {
    PLAYER.with_borrow_mut(|p| match p.command(op, arg, stage) {
        Ok(()) => p.out.len() as i32,
        Err(e) => {
            p.out = e.into_bytes();
            -(p.out.len() as i32)
        }
    })
}
