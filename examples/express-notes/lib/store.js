// lib/store.js
// A tiny JSON-file database: the whole dataset lives in memory and is written
// back to disk after every change (atomically, via a temp file + rename).
// Fine for an example; swap it for a real database in your app. Only
// services/notes.js talks to it.
const fs = require('fs');
const path = require('path');

const EMPTY = { users: [], notes: [] };

function createStore(file) {
    let data = load(file);

    return {
        get data() {
            return data;
        },
        /** Run `fn(data)`, then persist. Returns whatever `fn` returns. */
        write(fn) {
            const result = fn(data);
            save(file, data);
            return result;
        },
    };
}

function load(file) {
    try {
        const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
        return { ...EMPTY, ...parsed };
    } catch (error) {
        if (error.code !== 'ENOENT') throw new Error(`Could not read ${file}: ${error.message}`);
        return structuredClone(EMPTY);
    }
}

function save(file, data) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
    fs.renameSync(tmp, file);
}

module.exports = { createStore };
