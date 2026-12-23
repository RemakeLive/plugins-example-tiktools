//! Bounded chunked request/response transport shared by the provider crates.
//!
//! One message in flight at a time in each direction: the caller declares
//! the exact request length up front, pushes bounded chunks, dispatches the
//! assembled bytes to the handler exactly once, then pulls the bounded
//! response in chunks. Every transition is validated before any mutation,
//! so a failed call never corrupts the in-flight message. Memory use is
//! bounded by the declared lengths (hard cap 16 MiB either way) with no
//! up-front allocation sized by untrusted input.

use std::io;

use crate::wire::{CHUNK_BYTES, MAX_EXCHANGE_BYTES};

#[derive(Default)]
pub(crate) struct Exchange {
    state: State,
}

#[derive(Default)]
enum State {
    #[default]
    Idle,
    Receiving {
        expected: usize,
        bytes: Vec<u8>,
    },
    Sending {
        bytes: Vec<u8>,
        offset: usize,
    },
}

fn invalid_input(message: &'static str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidInput, message)
}

impl Exchange {
    /// Starts receiving a request of exactly `len` bytes. Only valid while
    /// idle: a partially received request or an unread response must be
    /// completed or reset first.
    pub(crate) fn begin(&mut self, len: u64) -> io::Result<()> {
        if !matches!(self.state, State::Idle) {
            return Err(invalid_input(
                "exchange is busy: finish or reset the in-flight message first",
            ));
        }
        if len == 0 || len > MAX_EXCHANGE_BYTES as u64 {
            return Err(invalid_input("declared length outside 1..=16 MiB"));
        }
        self.state = State::Receiving {
            expected: len as usize,
            bytes: Vec::new(),
        };
        Ok(())
    }

    /// Appends one bounded chunk to the in-flight request. The chunk and
    /// the running total are validated before any mutation; a failed push
    /// leaves the partial request untouched.
    pub(crate) fn push(&mut self, chunk: Vec<u8>) -> io::Result<()> {
        let State::Receiving { expected, bytes } = &mut self.state else {
            return Err(invalid_input("no request is being received"));
        };
        if chunk.is_empty() || chunk.len() > CHUNK_BYTES {
            return Err(invalid_input("chunk outside 1..=64 KiB"));
        }
        if bytes.len() + chunk.len() > *expected {
            return Err(invalid_input("chunk exceeds the declared request length"));
        }
        bytes.extend_from_slice(&chunk);
        Ok(())
    }

    /// Dispatches the complete assembled request to `run` exactly once and
    /// stages the bounded response for pulling. Incomplete requests fail
    /// without dispatching or consuming anything. A handler error or an
    /// out-of-bounds response drops the exchange back to idle; the handler
    /// is never retried.
    pub(crate) fn execute(
        &mut self,
        run: impl FnOnce(&[u8]) -> io::Result<Vec<u8>>,
    ) -> io::Result<u64> {
        let State::Receiving { expected, bytes } = &self.state else {
            return Err(invalid_input("no request is being received"));
        };
        if bytes.len() != *expected {
            return Err(invalid_input(
                "request is incomplete: declared bytes still missing",
            ));
        }
        let State::Receiving { bytes, .. } = std::mem::replace(&mut self.state, State::Idle) else {
            unreachable!("state checked above");
        };
        match run(&bytes) {
            Ok(output) if !output.is_empty() && output.len() <= MAX_EXCHANGE_BYTES => {
                let len = output.len() as u64;
                self.state = State::Sending {
                    bytes: output,
                    offset: 0,
                };
                Ok(len)
            }
            Ok(_) => Err(invalid_input("response outside 1..=16 MiB")),
            Err(error) => Err(error),
        }
    }

    /// Returns the next bounded chunk of the staged response. Delivering
    /// the final byte returns the exchange to idle.
    pub(crate) fn pull(&mut self) -> io::Result<Vec<u8>> {
        let State::Sending { bytes, offset } = &mut self.state else {
            return Err(invalid_input("no response is waiting"));
        };
        let end = (*offset + CHUNK_BYTES).min(bytes.len());
        let chunk = bytes[*offset..end].to_vec();
        *offset = end;
        if *offset >= bytes.len() {
            self.state = State::Idle;
        }
        Ok(chunk)
    }

    /// Drops any in-flight request or unread response without dispatching.
    pub(crate) fn reset(&mut self) {
        self.state = State::Idle;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pattern(len: usize) -> Vec<u8> {
        (0..len).map(|index| (index % 251) as u8).collect()
    }

    fn fill(exchange: &mut Exchange, request: &[u8]) {
        exchange.begin(request.len() as u64).unwrap();
        for chunk in request.chunks(CHUNK_BYTES) {
            exchange.push(chunk.to_vec()).unwrap();
        }
    }

    fn drain(exchange: &mut Exchange) -> Vec<u8> {
        let mut out = Vec::new();
        loop {
            let chunk = exchange.pull();
            match chunk {
                Ok(bytes) => out.extend_from_slice(&bytes),
                Err(_) => break,
            }
        }
        out
    }

    #[test]
    fn round_trips_over_one_mib_exactly_through_chunks_and_one_dispatch() {
        let request = pattern(1024 * 1024 + 12345);
        let mut exchange = Exchange::default();
        fill(&mut exchange, &request);
        let mut dispatches = 0_u32;
        let len = exchange
            .execute(|bytes| {
                dispatches += 1;
                assert_eq!(bytes, &request[..], "assembled request must be byte-exact");
                // Larger response than the request to exercise both caps.
                let mut output = vec![0_u8; bytes.len() + 999];
                for (index, byte) in output.iter_mut().enumerate() {
                    *byte = (index % 253) as u8;
                }
                Ok(output)
            })
            .expect("execute");
        assert_eq!(len, (request.len() + 999) as u64);
        assert_eq!(dispatches, 1);
        let assembled = drain(&mut exchange);
        assert_eq!(assembled.len(), request.len() + 999);
        assert!(assembled
            .iter()
            .enumerate()
            .all(|(index, byte)| *byte == (index % 253) as u8));
        // The channel is idle again: a fresh exchange can start.
        exchange.begin(16).unwrap();
        assert_eq!(dispatches, 1, "no implicit re-dispatch");
    }

    #[test]
    fn chunk_boundaries_are_exactly_64kib() {
        let mut exchange = Exchange::default();
        exchange.begin((CHUNK_BYTES * 2) as u64).unwrap();
        exchange.push(vec![7_u8; CHUNK_BYTES]).unwrap();
        exchange.push(vec![8_u8; CHUNK_BYTES]).unwrap();
        let len = exchange.execute(|bytes| Ok(bytes.to_vec())).unwrap();
        assert_eq!(len, (CHUNK_BYTES * 2) as u64);
        let first = exchange.pull().unwrap();
        assert_eq!(first.len(), CHUNK_BYTES);
        assert!(first.iter().all(|byte| *byte == 7));
        let second = exchange.pull().unwrap();
        assert_eq!(second.len(), CHUNK_BYTES);
        assert!(second.iter().all(|byte| *byte == 8));
        assert!(
            exchange.pull().is_err(),
            "fully drained channel must be idle"
        );
    }

    #[test]
    fn rejects_oversize_and_empty_and_zero_lengths() {
        let mut exchange = Exchange::default();
        assert!(exchange.begin(0).is_err());
        assert!(exchange.begin((MAX_EXCHANGE_BYTES + 1) as u64).is_err());
        exchange.begin(1024).unwrap();
        assert!(
            exchange.push(Vec::new()).is_err(),
            "empty chunks are rejected"
        );
        assert!(
            exchange.push(vec![0_u8; CHUNK_BYTES + 1]).is_err(),
            "oversize chunks are rejected"
        );
        // The failed pushes mutated nothing: the exact request still completes.
        let request = pattern(1024);
        for chunk in request.chunks(CHUNK_BYTES) {
            exchange.push(chunk.to_vec()).unwrap();
        }
        assert!(exchange.execute(|bytes| Ok(bytes.to_vec())).is_ok());
    }

    #[test]
    fn rejects_push_beyond_declared_length_without_mutation() {
        let mut exchange = Exchange::default();
        exchange.begin(4).unwrap();
        exchange.push(vec![1, 2]).unwrap();
        assert!(exchange.push(vec![3, 4, 5]).is_err(), "overrun must fail");
        // Untouched: exactly the remaining two bytes still fit.
        exchange.push(vec![3, 4]).unwrap();
        assert!(
            exchange.push(vec![9]).is_err(),
            "complete requests take no more bytes"
        );
    }

    #[test]
    fn sequencing_errors_are_rejected() {
        let mut exchange = Exchange::default();
        assert!(exchange.push(vec![1]).is_err(), "push before begin");
        assert!(exchange.pull().is_err(), "pull before anything");
        assert!(
            exchange.execute(|_| Ok(vec![1])).is_err(),
            "execute before begin"
        );
        exchange.begin(8).unwrap();
        assert!(exchange.begin(8).is_err(), "begin while receiving");
        exchange.push(vec![1, 2, 3, 4, 5, 6, 7, 8]).unwrap();
        assert!(
            exchange.begin(8).is_err(),
            "begin on a complete-but-undispatched request"
        );
        exchange.execute(|bytes| Ok(bytes.to_vec())).unwrap();
        assert!(
            exchange.begin(8).is_err(),
            "begin while an unread response is pending"
        );
        assert!(exchange.push(vec![1]).is_err(), "push while sending");
    }

    #[test]
    fn execute_on_incomplete_request_neither_dispatches_nor_consumes() {
        let mut exchange = Exchange::default();
        exchange.begin(10).unwrap();
        exchange.push(vec![1, 2, 3]).unwrap();
        let mut dispatches = 0_u32;
        assert!(exchange
            .execute(|_| {
                dispatches += 1;
                Ok(vec![1])
            })
            .is_err());
        assert_eq!(dispatches, 0, "no dispatch for partial input");
        // The partial request survives: pushing the rest still completes it.
        exchange.push(vec![4, 5, 6, 7, 8, 9, 10]).unwrap();
        let len = exchange
            .execute(|bytes| {
                assert_eq!(bytes, &[1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
                Ok(vec![42])
            })
            .unwrap();
        assert_eq!(len, 1);
    }

    #[test]
    fn callback_error_drops_to_idle_without_retry() {
        let mut exchange = Exchange::default();
        exchange.begin(1).unwrap();
        exchange.push(vec![1]).unwrap();
        let mut calls = 0_u32;
        let error = exchange
            .execute(|_| {
                calls += 1;
                Err(io::Error::new(io::ErrorKind::Other, "handler failed"))
            })
            .expect_err("handler error must surface");
        assert_eq!(error.kind(), io::ErrorKind::Other);
        assert_eq!(calls, 1);
        assert!(
            exchange.pull().is_err(),
            "no response is staged after a failure"
        );
        // Idle again: a new request can begin immediately.
        exchange.begin(1).unwrap();
    }

    #[test]
    fn oversize_or_empty_output_drops_to_idle() {
        for output in [vec![], vec![0_u8; MAX_EXCHANGE_BYTES + 1]] {
            let mut exchange = Exchange::default();
            exchange.begin(1).unwrap();
            exchange.push(vec![1]).unwrap();
            let planned = output.len();
            assert!(
                exchange.execute(|_| Ok(output)).is_err(),
                "output of {planned} must fail"
            );
            assert!(
                exchange.pull().is_err(),
                "no response staged for output of {planned}"
            );
            exchange.begin(1).unwrap();
        }
    }

    #[test]
    fn reset_discards_incomplete_requests() {
        let mut exchange = Exchange::default();
        exchange.begin(10).unwrap();
        exchange.push(vec![1, 2, 3]).unwrap();
        let mut dispatches = 0_u32;
        exchange.reset();
        assert!(exchange
            .execute(|_| {
                dispatches += 1;
                Ok(vec![1])
            })
            .is_err());
        assert_eq!(dispatches, 0);
        // And a fresh message can start.
        exchange.begin(2).unwrap();
        exchange.push(vec![9, 9]).unwrap();
        assert!(exchange.execute(|_| Ok(vec![1])).is_ok());
    }

    #[test]
    fn reset_discards_unread_responses() {
        let mut exchange = Exchange::default();
        exchange.begin(1).unwrap();
        exchange.push(vec![1]).unwrap();
        exchange.execute(|_| Ok(vec![1, 2, 3])).unwrap();
        exchange.reset();
        assert!(exchange.pull().is_err(), "reset drops the unread response");
        exchange.begin(1).unwrap();
    }

    #[test]
    fn accepts_exact_cap_messages() {
        let mut exchange = Exchange::default();
        exchange.begin(MAX_EXCHANGE_BYTES as u64).unwrap();
        exchange.reset();
        assert!(exchange.begin((MAX_EXCHANGE_BYTES + 1) as u64).is_err());
    }
}
