// Gera os ícones PNG provisórios (sem dependências): quadrado na cor do tema com um losango neutro.
// Uso: node scripts/gen-icons.mjs  ->  public/icons/icon-192.png, icon-512.png, icon-512-maskable.png
import { mkdirSync, writeFileSync } from 'node:fs'
import { crc32, deflateSync } from 'node:zlib'

const BG = [0x1b, 0x43, 0x32]
const FG = [0xf1, 0xf5, 0xf2]

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data])
  const out = Buffer.alloc(body.length + 8)
  out.writeUInt32BE(data.length, 0)
  body.copy(out, 4)
  out.writeUInt32BE(crc32(body), body.length + 4)
  return out
}

// ratio: metade da diagonal do losango em relação ao lado (maskable fica dentro da zona segura de 80%).
function png(size, ratio) {
  const raw = Buffer.alloc((size * 3 + 1) * size)
  const c = size / 2
  const r = size * ratio
  for (let y = 0; y < size; y++) {
    raw[y * (size * 3 + 1)] = 0
    for (let x = 0; x < size; x++) {
      const inside = Math.abs(x + 0.5 - c) + Math.abs(y + 0.5 - c) <= r
      const px = inside ? FG : BG
      raw.set(px, y * (size * 3 + 1) + 1 + x * 3)
    }
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr.set([8, 2, 0, 0, 0], 8)
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}

mkdirSync('public/icons', { recursive: true })
writeFileSync('public/icons/icon-192.png', png(192, 0.34))
writeFileSync('public/icons/icon-512.png', png(512, 0.34))
writeFileSync('public/icons/icon-512-maskable.png', png(512, 0.26))
