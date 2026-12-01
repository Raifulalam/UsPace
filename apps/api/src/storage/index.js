const config = require('../config/env');
const { LocalDiskStorage } = require('./localDisk');
const { CloudinaryStorage } = require('./cloudinary');

const local = new LocalDiskStorage(config.MEDIA_DIR);
const cloudinary = config.SOCIAL_MEDIA_STORAGE === 'cloudinary' ? new CloudinaryStorage() : null;

function driverFor(key) {
  if (typeof key === 'string' && key.startsWith('cloudinary:')) {
    if (!cloudinary) throw new Error('Cloudinary storage is not configured');
    return cloudinary;
  }
  return local;
}

const storage = {
  put: (key, readable, expectedBytes) => driverFor(key).put(key, readable, expectedBytes),
  createReadStream: (key) => driverFor(key).createReadStream(key),
  exists: (key) => driverFor(key).exists(key),
  delete: (key) => driverFor(key).delete(key),
};

function createSocialMediaStorageKey(ownerId, assetId, mime) {
  if (config.SOCIAL_MEDIA_STORAGE !== 'cloudinary') return `${ownerId}/${assetId}`;
  const resourceType = mime.startsWith('image/') ? 'image' : mime.startsWith('video/') ? 'video' : null;
  if (!resourceType) throw new Error('Unsupported social media type for Cloudinary');
  return `cloudinary:${resourceType}:${ownerId}/${assetId}`;
}

module.exports = {
  getStorage: () => storage,
  createSocialMediaStorageKey,
};
