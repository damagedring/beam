// A Beam-specific canonical JSON profile, not a general RFC 8785 implementation.
// Integral quantities are exact safe integers. No normalization changes identifiers.
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', {fatal:true,ignoreBOM:true});

const limits = Object.freeze({bytes:32 * 1024 * 1024, depth:20, nodes:1_200_000, string:2048, keys:64});

function validString(value) {
  if (value.length > limits.string || !value.isWellFormed()) throw Error('Invalid archive text');
  return JSON.stringify(value);
}

export function archiveCanonicalBytes(value) {
  let nodes = 0, size = 0;
  const chunks = [];
  function add(text) {
    size += encoder.encode(text).byteLength;
    if (size > limits.bytes) throw Error('Archive document is too large');
    chunks.push(text);
  }
  function write(node, depth) {
    if (++nodes > limits.nodes || depth > limits.depth) throw Error('Archive structure exceeds its limits');
    if (node === null || typeof node === 'boolean') add(String(node));
    else if (typeof node === 'string') add(validString(node));
    else if (Number.isSafeInteger(node) && !Object.is(node, -0)) add(String(node));
    else if (Array.isArray(node)) {
      add('[');
      for (let i = 0; i < node.length; i++) {
        if (i) add(',');
        if (!Object.hasOwn(node, i)) throw Error('Sparse archive array');
        write(node[i], depth + 1);
      }
      add(']');
    } else if (node && (Object.getPrototypeOf(node) === Object.prototype || Object.getPrototypeOf(node) === null)) {
      const keys = Object.keys(node).sort();
      if (keys.length > limits.keys) throw Error('Too many archive fields');
      add('{');
      for (let i = 0; i < keys.length; i++) {
        const key = keys[i];
        if (key === '__proto__' || key === 'prototype' || key === 'constructor') throw Error('Invalid archive field');
        if (i) add(',');
        add(validString(key) + ':');
        write(node[key], depth + 1);
      }
      add('}');
    } else throw Error('Unsupported archive value');
  }
  write(value, 0);
  return encoder.encode(chunks.join(''));
}

// Stop excessive nesting and structural token floods before parsing hostile input.
function preflight(text) {
  let depth = 0, nodes = 0, quoted = false, escape = false;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (quoted) {
      if (escape) escape = false;
      else if (c === 92) escape = true;
      else if (c === 34) quoted = false;
    } else if (c === 34) quoted = true;
    else if (c === 91 || c === 123) {
      if (++depth > limits.depth + 1) throw Error('Archive structure exceeds its limits');
    } else if (c === 93 || c === 125) depth--;
    else if (c === 44 && ++nodes > limits.nodes) throw Error('Archive structure exceeds its limits');
  }
}

export function readArchiveCanonical(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength > limits.bytes) throw Error('Invalid archive byte length');
  const text = decoder.decode(bytes);
  preflight(text);
  const value = JSON.parse(text);
  const canonical = archiveCanonicalBytes(value);
  // Reject duplicate object keys, alternate encodings, numeric ambiguity and
  // noncanonical spacing without rendering partially parsed evidence anywhere.
  if (canonical.length !== bytes.length || canonical.some((byte, i) => byte !== bytes[i])) {
    throw Error('Archive document is not canonical');
  }
  return value;
}
