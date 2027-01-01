// Undo/redo over immutable project snapshots.
export function createHistory(initial, limit = 200) {
  let past = [], present = initial, future = [];
  return {
    get state() { return present; },
    get canUndo() { return past.length > 0; },
    get canRedo() { return future.length > 0; },
    apply(op, ...args) {
      const next = op(present, ...args); // if op throws, nothing changes
      past = [...past, present].slice(-limit); present = next; future = [];
      return present;
    },
    undo() { if (past.length) { future.unshift(present); present = past.pop(); } return present; },
    redo() { if (future.length) { past.push(present); present = future.shift(); } return present; },
    reset(p) { past = []; future = []; present = p; },
  };
}
