const test = require('node:test');
const assert = require('node:assert/strict');
const { Readable, Writable } = require('stream');
const { CloudinaryStorage, parseKey } = require('../src/storage/cloudinary');

const key = `cloudinary:image:${'a'.repeat(24)}/${'b'.repeat(24)}`;

test('Cloudinary storage uploads authenticated social media and verifies its byte count', async () => {
  let uploadOptions;
  let uploaded = 0;
  const client = {
    uploader: {
      upload_stream(options, callback) {
        uploadOptions = options;
        const stream = new Writable({
          write(chunk, encoding, done) {
            uploaded += chunk.length;
            done();
          },
        });
        stream.on('finish', () => callback(null, { public_id: options.public_id }));
        return stream;
      },
    },
  };
  const storage = new CloudinaryStorage(client);

  await storage.put(key, Readable.from([Buffer.from('image bytes')]), 11);

  assert.equal(uploaded, 11);
  assert.equal(uploadOptions.type, 'authenticated');
  assert.equal(uploadOptions.resource_type, 'image');
  assert.equal(uploadOptions.public_id, `${'a'.repeat(24)}/${'b'.repeat(24)}`);
});

test('Cloudinary storage rejects invalid keys and incorrect upload sizes', async () => {
  assert.throws(() => parseKey('cloudinary:image:invalid'), /Invalid Cloudinary storage key/);

  const client = {
    uploader: {
      upload_stream() {
        return new Writable({ write(chunk, encoding, done) { done(); } });
      },
    },
  };
  const storage = new CloudinaryStorage(client);

  await assert.rejects(
    storage.put(key, Readable.from([Buffer.from('short')]), 6),
    /smaller than declared/,
  );
});
