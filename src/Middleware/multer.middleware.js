import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import multer from 'multer';
import { fileTypeFromFile } from 'file-type';
import { BadRequestException } from '../Common/Utils/Errors/exceptions.error.js';

const mimeForExtension = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };
export const uploadBaseDir = process.env.VERCEL ? os.tmpdir() : process.cwd();
const roots = ['uploads', 'uploaded'].map(folder => path.resolve(uploadBaseDir, folder));
const contained = filename => roots.some(root => filename.startsWith(`${root}${path.sep}`));
export function removeUploadedFile(file) {
  if (!file?.path) return;
  const target = path.resolve(file.path);
  if (contained(target)) { try { fs.unlinkSync(target); } catch {} }
}

function detectMagicMime(filePath) {
  let fd;
  try {
    fd = fs.openSync(filePath, 'r');
    const header = Buffer.alloc(12);
    const bytesRead = fs.readSync(fd, header, 0, 12, 0);
    if (bytesRead >= 8 && header.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
      return { ext: 'png', mime: 'image/png' };
    }
    if (bytesRead >= 3 && header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff) {
      return { ext: 'jpg', mime: 'image/jpeg' };
    }
    if (bytesRead >= 12 && header.subarray(0, 4).toString('ascii') === 'RIFF' && header.subarray(8, 12).toString('ascii') === 'WEBP') {
      return { ext: 'webp', mime: 'image/webp' };
    }
    return undefined;
  } catch {
    return undefined;
  } finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch {}
    }
  }
}

export async function verifyFileSignature(file) {
  if (!file?.path) return;
  try {
    if (!contained(path.resolve(file.path))) throw new Error('Invalid upload destination.');
    let type;
    try {
      type = await fileTypeFromFile(file.path);
    } catch {
      type = undefined;
    }
    if (!type) {
      type = detectMagicMime(file.path);
    }
    const expected = mimeForExtension[path.extname(file.originalname || '').toLowerCase()];
    if (!type || !expected || file.mimetype !== expected || type.mime !== expected) throw new Error('Signature mismatch.');
    file.detectedSignature = type;
    file.path = file.path.replace(/\\/g, '/');
    return type;
  } catch {
    removeUploadedFile(file);
    throw new BadRequestException('Upload a genuine JPG, PNG, or WebP image with a matching file extension and content type.', null, 'INVALID_FILE_SIGNATURE');
  }
}

export const multerUpload = ({ desiredPath = 'Profiles', folderName = 'uploads' } = {}) => {
  const root = path.resolve(uploadBaseDir, folderName);
  const destination = path.resolve(root, desiredPath);
  if (!roots.includes(root) || !destination.startsWith(`${root}${path.sep}`)) throw new Error('Invalid upload destination.');
  if (!process.env.VERCEL) {
    fs.mkdirSync(destination, { recursive: true });
  }
  const upload = multer({
    storage: multer.diskStorage({
      destination(_req, _file, cb) {
        try {
          fs.mkdirSync(destination, { recursive: true });
          cb(null, destination);
        } catch (err) {
          cb(err, destination);
        }
      },
      filename(_req, file, cb) {
        cb(null, `${crypto.randomUUID()}${path.extname(file.originalname).toLowerCase()}`);
      },
    }),
    fileFilter(req, file, cb) {
      const expected = mimeForExtension[path.extname(file.originalname || '').toLowerCase()];
      if (expected && expected === file.mimetype) cb(null, true);
      else cb(new BadRequestException('Upload a JPG, PNG, or WebP image with a matching content type.'), false);
    },
    limits: { fileSize: 4 * 1024 * 1024, files: 1, fields: 5, parts: 6, fieldSize: 4096, fieldNameSize: 100 },
  });
  upload.single = (fieldName = 'profile') => {
    const fields = [...new Set([fieldName, 'profile', 'profile_image', 'file', 'avatar'])].map(name => ({ name, maxCount: 1 }));
    return (req, res, next) => upload.fields(fields)(req, res, async error => {
      const files = Object.values(req.files || {}).flat();
      if (error || files.length !== 1) {
        files.forEach(removeUploadedFile);
        return next(new BadRequestException('Upload exactly one image of at most 4 MB.', null, error?.code || 'MISSED_FILE'));
      }
      req.file = files[0];
      try { await verifyFileSignature(req.file); next(); } catch (failure) { next(failure); }
    });
  };
  return upload;
};
export default multerUpload;
