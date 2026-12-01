// Minimal ZIP read/write for series backups, no dependency (node:zlib for CRC-32 and deflate).
// Writing stores files uncompressed (images and videos are already compressed) and streams to disk one file at a
// time. Reading accepts stored and deflated entries, so a backup that was unzipped and zipped again still imports.
// Limits: no ZIP64 (each file and the whole archive must stay under 4 GB), no encryption, no multi-disk archives.
import { closeSync, openSync, readSync, writeSync, fstatSync } from 'node:fs'
import { crc32, inflateRawSync } from 'node:zlib'

const MAX = 0xffffffff
const dosTime = (d: Date) => ({
  time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
  date: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
})

export class ZipWriter {
  private fd: number
  private offset = 0
  private central: Buffer[] = []
  private count = 0
  constructor(path: string) {
    this.fd = openSync(path, 'w')
  }
  private write(b: Buffer) {
    writeSync(this.fd, b)
    this.offset += b.length
    if (this.offset > MAX) throw new Error('ไฟล์ zip ใหญ่เกิน 4 GB — ลองไม่รวมไฟล์ export ของตอน')
  }
  add(name: string, data: Buffer, mtime = new Date()) {
    if (data.length > MAX) throw new Error(`ไฟล์ ${name} ใหญ่เกิน 4 GB`)
    const nameBuf = Buffer.from(name, 'utf8')
    const crc = crc32(data) >>> 0
    const { time, date } = dosTime(mtime)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4) // version needed
    local.writeUInt16LE(0x0800, 6) // UTF-8 names
    local.writeUInt16LE(0, 8) // stored
    local.writeUInt16LE(time, 10)
    local.writeUInt16LE(date, 12)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(data.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(nameBuf.length, 26)
    local.writeUInt16LE(0, 28)
    const at = this.offset
    this.write(local)
    this.write(nameBuf)
    this.write(data)
    const c = Buffer.alloc(46)
    c.writeUInt32LE(0x02014b50, 0)
    c.writeUInt16LE(20, 4)
    c.writeUInt16LE(20, 6)
    c.writeUInt16LE(0x0800, 8)
    c.writeUInt16LE(0, 10)
    c.writeUInt16LE(time, 12)
    c.writeUInt16LE(date, 14)
    c.writeUInt32LE(crc, 16)
    c.writeUInt32LE(data.length, 20)
    c.writeUInt32LE(data.length, 24)
    c.writeUInt16LE(nameBuf.length, 28)
    c.writeUInt32LE(at, 42)
    this.central.push(c, nameBuf)
    this.count++
  }
  close() {
    const start = this.offset
    for (const b of this.central) this.write(b)
    const size = this.offset - start
    const end = Buffer.alloc(22)
    end.writeUInt32LE(0x06054b50, 0)
    end.writeUInt16LE(this.count, 8)
    end.writeUInt16LE(this.count, 10)
    end.writeUInt32LE(size, 12)
    end.writeUInt32LE(start, 16)
    this.write(end)
    closeSync(this.fd)
  }
}

export interface ZipEntry { name: string; method: number; size: number; packed: number; crc: number; offset: number }

/** Reads entries on demand from a zip file on disk. */
export class ZipReader {
  private fd: number
  entries: ZipEntry[] = []
  constructor(path: string) {
    this.fd = openSync(path, 'r')
    const total = fstatSync(this.fd).size
    // end of central directory: last 22 bytes + up to 64 KB comment
    const tail = Math.min(total, 22 + 65535)
    const buf = Buffer.alloc(tail)
    readSync(this.fd, buf, 0, tail, total - tail)
    let eocd = -1
    for (let i = tail - 22; i >= 0; i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break }
    if (eocd < 0) throw new Error('ไม่ใช่ไฟล์ zip')
    const count = buf.readUInt16LE(eocd + 10)
    const cdSize = buf.readUInt32LE(eocd + 12)
    const cdStart = buf.readUInt32LE(eocd + 16)
    if (cdStart === MAX || count === 0xffff) throw new Error('ไฟล์ zip ใหญ่เกินที่รองรับ (ZIP64)')
    const cd = Buffer.alloc(cdSize)
    readSync(this.fd, cd, 0, cdSize, cdStart)
    let p = 0
    for (let i = 0; i < count; i++) {
      if (cd.readUInt32LE(p) !== 0x02014b50) throw new Error('ไฟล์ zip เสีย')
      const flags = cd.readUInt16LE(p + 8)
      if (flags & 1) throw new Error('ไฟล์ zip ที่ตั้งรหัสผ่านใช้ไม่ได้')
      const nameLen = cd.readUInt16LE(p + 28)
      const extraLen = cd.readUInt16LE(p + 30)
      const commentLen = cd.readUInt16LE(p + 32)
      this.entries.push({
        name: cd.toString('utf8', p + 46, p + 46 + nameLen),
        method: cd.readUInt16LE(p + 10),
        crc: cd.readUInt32LE(p + 16),
        packed: cd.readUInt32LE(p + 20),
        size: cd.readUInt32LE(p + 24),
        offset: cd.readUInt32LE(p + 42),
      })
      p += 46 + nameLen + extraLen + commentLen
    }
  }
  read(e: ZipEntry): Buffer {
    const head = Buffer.alloc(30)
    readSync(this.fd, head, 0, 30, e.offset)
    if (head.readUInt32LE(0) !== 0x04034b50) throw new Error(`ไฟล์ zip เสีย (${e.name})`)
    const start = e.offset + 30 + head.readUInt16LE(26) + head.readUInt16LE(28)
    const packed = Buffer.alloc(e.packed)
    readSync(this.fd, packed, 0, e.packed, start)
    const data = e.method === 0 ? packed : e.method === 8 ? inflateRawSync(packed) : null
    if (!data) throw new Error(`ไฟล์ ${e.name} บีบอัดแบบที่ไม่รองรับ`)
    if (data.length !== e.size || (crc32(data) >>> 0) !== e.crc) throw new Error(`ไฟล์ ${e.name} ในไฟล์ zip เสีย`)
    return data
  }
  close() {
    closeSync(this.fd)
  }
}
