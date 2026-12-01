const request = require('supertest');
const { createApp } = require('../src/app');
const { startDb, stopDb, registerUser, authed, makeCouple } = require('./helpers');

const app = createApp();
beforeAll(startDb);
afterAll(stopDb);

test('solo accounts can publish, browse, like, and comment on social posts', async () => {
  const author = await registerUser(app);
  const reader = await registerUser(app);
  const A = authed(app, author);
  const B = authed(app, reader);
  const created = await A.post('/api/v1/social/posts', { kind: 'wish', text: 'Wishing everyone a lovely day' });
  expect(created.status).toBe(201);
  expect(created.body.data.post.author.username).toBe(author.body.username);

  const feed = await B.get('/api/v1/social/feed');
  expect(feed.status).toBe(200);
  expect(feed.body.data.posts[0].text).toBe('Wishing everyone a lovely day');
  expect((await B.put(`/api/v1/social/posts/${created.body.data.post.id}/like`, { liked: true })).body.data).toMatchObject({ liked: true, likes: 1 });
  const comment = await B.post(`/api/v1/social/posts/${created.body.data.post.id}/comments`, { text: 'Lovely!' });
  expect(comment.status).toBe(201);
  expect(comment.body.data.comment.author.username).toBe(reader.body.username);
  expect((await A.get(`/api/v1/social/posts/${created.body.data.post.id}/comments`)).body.data.comments).toHaveLength(1);
});

test('blocking hides public posts and prevents social interactions', async () => {
  const author = await registerUser(app);
  const reader = await registerUser(app);
  const A = authed(app, author);
  const B = authed(app, reader);
  const post = await A.post('/api/v1/social/posts', { kind: 'post', text: 'Hello' });
  await B.post('/api/v1/safety/blocks', { username: author.body.username });
  expect((await B.get('/api/v1/social/feed')).body.data.posts).toHaveLength(0);
  expect((await B.put(`/api/v1/social/posts/${post.body.data.post.id}/like`, { liked: true })).status).toBe(404);
});

test('anonymous join-interest messages are shown without sender identity and can be disabled', async () => {
  const { A } = await makeCouple(app);
  const coupleId = (await A.get('/api/v1/couples/me')).body.data.couple.id;
  await A.patch('/api/v1/couples/me', { acceptJoinMessages: true });
  const solo = await registerUser(app);
  const S = authed(app, solo);
  expect((await S.get('/api/v1/social/couples')).body.data.couples).toContainEqual({ id: coupleId, name: 'Us' });
  expect((await S.post(`/api/v1/social/couples/${coupleId}/messages`, { text: 'May I join?' })).status).toBe(201);
  const inbox = await A.get('/api/v1/social/join-messages/inbox');
  expect(inbox.status).toBe(200);
  expect(inbox.body.data.messages[0].text).toBe('May I join?');
  expect(JSON.stringify(inbox.body.data.messages[0])).not.toMatch(/senderId|username|email|user\d+/);
  expect((await S.get('/api/v1/social/join-messages/sent')).body.data.messages[0].coupleName).toBe('Us');

  await A.patch('/api/v1/couples/me', { acceptJoinMessages: false });
  expect((await S.get('/api/v1/social/couples')).body.data.couples).toHaveLength(0);
  expect((await S.post(`/api/v1/social/couples/${coupleId}/messages`, { text: 'Another message' })).status).toBe(404);
});

test('social image uploads are size-bound, private until attached, and removed with their post', async () => {
  const author = await registerUser(app);
  const reader = await registerUser(app);
  const A = authed(app, author);
  const B = authed(app, reader);
  const bytes = Buffer.from([0xff, 0xd8, 0xff, 0x00, 0x01]);
  const reserved = await A.post('/api/v1/social/media', { mime: 'image/jpeg', sizeBytes: bytes.length });
  expect(reserved.status).toBe(201);
  const mediaId = reserved.body.data.asset.id;
  const upload = await request(app)
    .put(`/api/v1/social/media/${mediaId}/blob`)
    .set('Authorization', `Bearer ${author.token}`)
    .set('Content-Type', 'application/octet-stream')
    .send(bytes);
  expect(upload.status).toBe(200);
  expect((await B.get(`/api/v1/social/media/${mediaId}/blob`)).status).toBe(404);

  const post = await A.post('/api/v1/social/posts', { kind: 'post', text: 'A photo', mediaId });
  expect(post.status).toBe(201);
  const media = await B.get(`/api/v1/social/media/${mediaId}/blob`).buffer(true).parse((res, callback) => {
    const chunks = [];
    res.on('data', (chunk) => chunks.push(chunk));
    res.on('end', () => callback(null, Buffer.concat(chunks)));
  });
  expect(media.status).toBe(200);
  expect(media.headers['content-type']).toMatch(/^image\/jpeg/);
  expect(Buffer.compare(media.body, bytes)).toBe(0);
  expect((await A.del(`/api/v1/social/posts/${post.body.data.post.id}`)).status).toBe(204);
  expect((await B.get(`/api/v1/social/media/${mediaId}/blob`)).status).toBe(404);
});

test('reels require a video upload and appear in the reels feed', async () => {
  const author = await registerUser(app);
  const reader = await registerUser(app);
  const A = authed(app, author);
  const B = authed(app, reader);
  expect((await A.post('/api/v1/social/posts', { kind: 'reel', text: 'My reel' })).status).toBe(400);

  const bytes = Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]);
  const reserved = await A.post('/api/v1/social/media', { mime: 'video/mp4', sizeBytes: bytes.length });
  const mediaId = reserved.body.data.asset.id;
  const upload = await request(app)
    .put(`/api/v1/social/media/${mediaId}/blob`)
    .set('Authorization', `Bearer ${author.token}`)
    .set('Content-Type', 'application/octet-stream')
    .send(bytes);
  expect(upload.status).toBe(200);
  const post = await A.post('/api/v1/social/posts', { kind: 'reel', text: 'My reel', mediaId });
  expect(post.status).toBe(201);
  expect((await B.get('/api/v1/social/feed?kind=reel')).body.data.posts[0].mediaMime).toBe('video/mp4');
  expect((await A.post('/api/v1/social/posts', { kind: 'reel', text: 'Re-use the reel', mediaId })).status).toBe(409);
});
