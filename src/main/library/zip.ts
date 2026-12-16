/**
 * Reads chosen entries of a zip file (a .pptx deck is one), with node's own zlib: no dependency.
 * Only stored and deflated entries are read; zip64 and encrypted archives are refused.
 */
import { inflateRawSync } from 'node:zlib'

const END = 0x06054b50
const CENTRAL = 0x02014b50
const LOCAL = 0x04034b50
/** Most one entry may unpack to, so a hostile file can't fill the memory. */
const ENTRY_MAX = 32 * 1024 * 1024

export class ZipError extends Error {}

export function readZip(
  buf: Buffer,
  wanted: (name: string) => boolean,
  entryMax = ENTRY_MAX
): Map<string, Buffer> {
  // The end record sits in the last 22 bytes, plus a comment of up to 64 KB.
  let end = -1
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--)
    if (buf.readUInt32LE(i) === END) {
      end = i
      break
    }
  if (end < 0) throw new ZipError('This file is not a zip archive.')
  const count = buf.readUInt16LE(end + 10)
  let at = buf.readUInt32LE(end + 16)
  const out = new Map<string, Buffer>()
  for (let n = 0; n < count; n++) {
    if (at + 46 > buf.length || buf.readUInt32LE(at) !== CENTRAL)
      throw new ZipError('The zip archive is damaged.')
    const flags = buf.readUInt16LE(at + 8)
    const method = buf.readUInt16LE(at + 10)
    const packed = buf.readUInt32LE(at + 20)
    const size = buf.readUInt32LE(at + 24)
    const nameLen = buf.readUInt16LE(at + 28)
    const extraLen = buf.readUInt16LE(at + 30)
    const commentLen = buf.readUInt16LE(at + 32)
    const local = buf.readUInt32LE(at + 42)
    const name = buf.toString('utf8', at + 46, at + 46 + nameLen)
    at += 46 + nameLen + extraLen + commentLen
    if (!wanted(name)) continue
    if (flags & 1) throw new ZipError('The zip archive is encrypted.')
    if (size > entryMax || packed === 0xffffffff) throw new ZipError(`${name} is too big to read.`)
    if (local + 30 > buf.length || buf.readUInt32LE(local) !== LOCAL)
      throw new ZipError('The zip archive is damaged.')
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28)
    const data = buf.subarray(start, start + packed)
    if (method === 0) out.set(name, Buffer.from(data))
    else if (method === 8) out.set(name, inflateRawSync(data, { maxOutputLength: entryMax }))
    else throw new ZipError(`${name} uses a packing this app can't read.`)
  }
  return out
}
