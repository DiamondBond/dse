// SPDX-License-Identifier: GPL-3.0-only
// Bounded local inspection. The media element owns all decoding and seeking.
// Never interpret tags as markup, paths, embedded web pages or network URLs.
const HEADER = 64 * 1024;
const LIMIT = 2 * 1024 * 1024;
const utf8 = new TextDecoder();
const ascii = new TextDecoder('windows-1252');
const str = (a, p, n) => ascii.decode(a.subarray(p, p+n));
const u16 = (a, p) => a[p]*256 + a[p+1];
const u24 = (a, p) => u16(a, p)*256 + a[p+2];
const u32 = (a, p) => u24(a, p)*256 + a[p+3];
const le32 = (a, p) => a[p] + 256*(a[p+1] + 256*(a[p+2] + 256*a[p+3]));
const sync = (a,p) => ((a[p]*128 + a[p+1])*128 + a[p+2])*128 + a[p+3];
const clean = t => t.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').trim().slice(0, 512);
const read = async (file, offset, n) =>
  new Uint8Array(await file.slice(offset, offset+Math.min(n, LIMIT)).arrayBuffer());

function picture(tags, raw) {
  if (tags.cover || !raw.length || raw.length > LIMIT) return;
  const type = raw[0] === 255 && raw[1] === 216 && raw[2] === 255 ? 'image/jpeg'
    : u32(raw,0) === 0x89504e47 && u32(raw,4) === 0x0d0a1a0a ? 'image/png' : '';
  if (type) tags.cover = new Blob([raw], {type});
}

function id3(a, tags) {
  const v = a[3];
  if (v !== 3 && v !== 4) return;
  let p = 10;
  if (a[5]&64) p += v === 4 ? sync(a,p) : 4 + u32(a,p);
  const stop = Math.min(a.length, 10 + sync(a,6));
  for (let i = 0; i < 512 && p+10 <= stop; i++) {
    const key = str(a,p,4), size = v === 4 ? sync(a,p+4) : u32(a,p+4);
    const end = p+10+size;
    if (!size || end > stop) break;
    const data = a.subarray(p+10,end);
    const encoding = data[0];
    if (key === 'TIT2' || key === 'TPE1') {
      const codec = encoding === 0 ? ascii : encoding === 3 ? utf8 :
        new TextDecoder(encoding === 2 || u16(data,1) === 0xfeff ? 'utf-16be' : 'utf-16le');
      tags[key === 'TIT2' ? 'title' : 'artist'] = clean(codec.decode(data.subarray(1,1025)));
    } else if (key === 'APIC') {
      const mimeEnd = data.indexOf(0,1);
      if (mimeEnd > 0) {
        const step = encoding === 1 || encoding === 2 ? 2 : 1;
        let pos = mimeEnd+2;
        while (pos < data.length && (data[pos] || (step === 2 && data[pos+1]))) pos += step;
        picture(tags, data.subarray(pos+step));
      }
    }
    p = end;
  }
}

function vorbis(a, tags) {
  let p = le32(a,0)+4;
  const count = Math.min(512, le32(a,p));
  p += 4;
  for (let i = 0; i < count && p+4 <= a.length; ++i) {
    const length = le32(a,p);
    p += 4;
    if (p+length > a.length) break;
    const value = utf8.decode(a.subarray(p,p+Math.min(length,2048)));
    const at = value.indexOf('='), key = value.slice(0,at).toLowerCase();
    if ((key === 'artist' || key === 'title') && !tags[key]) tags[key] = clean(value.slice(at+1));
    p += length;
  }
}

function flac(a, tags) {
  let p = 4;
  for (let i = 0; i < 256 && p+4 <= a.length; ++i) {
    const code = a[p], type = code&127, end = p+4+u24(a,p+1);
    if (end > a.length) break;
    const data = a.subarray(p+4,end);
    if (type === 4) vorbis(data, tags);
    if (type === 6) {
      let pos = 8+u32(data,4);
      pos += 4+u32(data,pos)+16;
      const length = u32(data,pos);
      if (pos+4+length <= data.length) picture(tags, data.subarray(pos+4,pos+4+length));
    }
    if (code&128) break;
    p = end;
  }
}

function boxes(a, start, end, info, depth = 0) {
  if (depth > 7) return;
  for (let p = start, i = 0; i < 4096 && p+8 <= end; ++i) {
    const length = u32(a,p), type = str(a,p+4,4), next = p+length;
    if (length < 8 || next > end) break;
    const content = p+8;
    if (['trak','mdia','minf','stbl','udta','meta','ilst','stsd'].includes(type)) {
      const skip = type === 'meta' ? 4 : type === 'stsd' ? 8 : 0;
      boxes(a, content+skip, next, info, depth+1);
    } else if (type === 'mp4a' && length >= 36) {
      info.channels = u16(a,p+24);
      info.rate = u16(a,p+32);
      // Some MP4 sample entries say 2 even for mono. Prefer AudioSpecificConfig.
      for (let j = p+36; j+12 <= next && j < p+240; j++) {
        if (str(a,j,4) !== 'esds') continue;
        for (let k=j+8; k < Math.min(j+100,next-3); ++k) {
          if (a[k] !== 5) continue;
          let t = k+1;
          while (t < k+5 && a[t]&128) ++t;
          if (!(a[t] >= 2 && t+1+a[t] <= next)) continue;
          const channels = (a[t+2] >> 3)&15;
          if (channels) info.channels = channels;
          break;
        }
        break;
      }
    } else if (['©nam', '©ART','aART','covr'].includes(type) && length > 24 &&
               str(a,content+4,4) === 'data') {
      const raw = a.subarray(content+16,next);
      if (type === 'covr') picture(info,raw);
      else info[type === '©nam' ? 'title' : 'artist'] = clean(utf8.decode(raw.subarray(0,2048)));
    }
    p = next;
  }
}

async function mp4(file, header) {
  for (let p=0, i=0; i < 64 && p+8 <= file.size; i++) {
    const a = p+16 <= header.length ? header.subarray(p,p+16) : await read(file,p,16);
    let size = u32(a,0), skip = 8;
    if (size === 1) {
      size = 4294967296*u32(a,8) + u32(a,12);
      skip = 16;
    }
    if (size < skip || !Number.isSafeInteger(size) || p+size > file.size) break;
    if (str(a,4,4) === 'moov') {
      const data = await read(file,p+skip,size-skip), info = { format: 'M4A' };
      boxes(data,0,data.length,info);
      if (info.channels) return info;
      break;
    }
    p += size;
  }
  throw new Error('Could not verify a stereo AAC track. Choose a stereo WAV or MP3.');
}

function compressed(a) {
  for (let p=0; p+6 <= a.length; ++p) {
    if (a[p] !== 255 || (a[p+1]&0xe0) !== 0xe0) continue;
    const v = (a[p+1]>>3)&3, layer = (a[p+1]>>1)&3;
    if (!layer && (a[p+1]&0xf6) === 0xf0) {
      const idx = (a[p+2]>>2)&15;
      const rate = [96000,88200,64000,48000,44100,32000,24000,22050,16000,12000,11025,8000][idx];
      const channels = ((a[p+2]&1)<<2) | (a[p+3]>>6);
      if (rate && channels) return {format:'AAC', rate, channels};
    }
    if (v === 1 || layer !== 1 || !(a[p+2]>>4) || a[p+2]>>4 === 15) continue;
    const rate = [44100,48000,32000][a[p+2]>>2&3] / (v === 3 ? 1 : v === 2 ? 2 : 4);
    if (rate) return {format:'MP3', rate, channels: (a[p+3]>>6) === 3 ? 1 : 2};
  }
  return null;
}

// Count only complete, digital-zero frames visible in the bounded WAV
// prefix. This distinguishes source silence from a decoder's idle quanta
// without decoding a second copy of the track.
function wavLead(a, start, size, bytes, zero) {
  const end = Math.min(a.length, start + size);
  let p = start;
  while (p < end && a[p] === zero) ++p;
  return Math.floor((p-start)/bytes);
}

export async function inspect(file) {
  const a = await read(file, 0, HEADER);
  let info;
  if (str(a,0,4) === 'RIFF' && str(a,8,4) === 'WAVE') {
    let bytes = 0;
    for (let p=12; p+8 <= a.length;) {
      const size = le32(a,p+4);
      if (str(a,p,4) === 'fmt ' && size >= 16 && p+24 <= a.length) {
        const code = a[p+8] + a[p+9]*256;
        if (![1,3,65534].includes(code)) break;
        info = {format:'WAV', rate:le32(a,p+12), channels:a[p+10]+256*a[p+11]};
        const bits = a[p+22]+256*a[p+23], align = a[p+20]+256*a[p+21];
        if (info.channels === 2 && [8,16,24,32,64].includes(bits) && align === bits/4)
          bytes = align;
      } else if (str(a,p,4) === 'data' && bytes) {
        info.silence = wavLead(a,p+8,size,bytes,bytes === 2 ? 128 : 0);
        break;
      }
      p += 8 + size + size%2;
    }
  } else if (str(a,0,4) === 'fLaC' && a.length >= 42 && (a[4]&127) === 0) {
    info = {format:'FLAC', rate:u24(a,18)>>>4, channels:1+((a[20]>>1)&7),
            tags: async () => { const data={}; flac(await read(file,0,LIMIT), data); return data; }};
  } else if (str(a,4,4) === 'ftyp') {
    info = await mp4(file,a);
  } else {
    const tag = str(a,0,3) === 'ID3' ? 10+sync(a,6) : 0;
    if (tag <= file.size) {
      info = compressed(tag ? await read(file,tag,HEADER) : a);
      if (info && tag) info.tags = async () => {
        const data = {};
        id3(await read(file,0,tag), data);
        return data;
      };
    }
  }
  if (!info || !info.rate) throw new Error('Couldn’t read this file. Choose a stereo WAV, FLAC or MP3.');
  if (info.channels !== 2) throw new Error(
    `This file has ${info.channels === 1 ? 'one channel' : info.channels+' channels'}. Choose a stereo song.`);
  return info;
}
