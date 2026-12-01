const { PassThrough, Readable } = require('stream');
const { pipeline } = require('stream/promises');
const cloudinary = require('cloudinary').v2;
const { ExactSizeStream } = require('./localDisk');

const KEY_PATTERN = /^cloudinary:(image|video):([a-f0-9]{24})\/([a-f0-9]{24})$/;

cloudinary.config({ secure: true, urlAnalytics: false });

function parseKey(key) {
  const match = KEY_PATTERN.exec(key);
  if (!match) throw new Error('Invalid Cloudinary storage key');
  return {
    resourceType: match[1],
    publicId: `${match[2]}/${match[3]}`,
  };
}

class CloudinaryStorage {
  constructor(client = cloudinary) {
    this.client = client;
    if (client === cloudinary) {
      const settings = client.config();
      if (!settings.cloud_name || !settings.api_key || !settings.api_secret) {
        throw new Error('Cloudinary credentials are not configured');
      }
    }
  }

  async put(key, readable, expectedBytes) {
    const { resourceType, publicId } = parseKey(key);
    await new Promise((resolve, reject) => {
      const uploadStream = this.client.uploader.upload_stream({
        public_id: publicId,
        resource_type: resourceType,
        type: 'authenticated',
        overwrite: false,
        unique_filename: false,
        use_filename: false,
      }, (error, result) => {
        if (error) {
          reject(error);
          return;
        }
        if (!result?.public_id) {
          reject(new Error('Cloudinary returned no uploaded asset'));
          return;
        }
        resolve(result);
      });

      pipeline(readable, new ExactSizeStream(expectedBytes), uploadStream).catch(reject);
    });
  }

  createReadStream(key) {
    const { resourceType, publicId } = parseKey(key);
    const target = new PassThrough();
    const url = this.client.url(publicId, {
      resource_type: resourceType,
      type: 'authenticated',
      sign_url: true,
      secure: true,
    });
    const controller = new AbortController();
    target.once('close', () => controller.abort());

    void fetch(url, { signal: controller.signal }).then((response) => {
      if (!response.ok || !response.body) {
        throw new Error(`Cloudinary media download failed with HTTP ${response.status}`);
      }
      return pipeline(Readable.fromWeb(response.body), target);
    }).catch((error) => {
      if (!controller.signal.aborted) target.destroy(error);
    });

    return target;
  }

  async exists(key) {
    const { resourceType, publicId } = parseKey(key);
    try {
      await this.client.api.resource(publicId, {
        resource_type: resourceType,
        type: 'authenticated',
      });
      return true;
    } catch (error) {
      if (error.http_code === 404) return false;
      throw error;
    }
  }

  async delete(key) {
    const { resourceType, publicId } = parseKey(key);
    const result = await this.client.uploader.destroy(publicId, {
      resource_type: resourceType,
      type: 'authenticated',
      invalidate: true,
    });
    if (result.result !== 'ok' && result.result !== 'not found') {
      throw new Error(`Cloudinary could not delete media: ${result.result}`);
    }
  }
}

module.exports = { CloudinaryStorage, parseKey };
