'use client';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Heart, Home as HomeIcon, MessageCircle, Plus, Send, Trash2, UserRound, Video } from 'lucide-react';
import { api, API_BASE, ApiError, fetchResponse, getToken, tryRefresh } from '@/lib/api';
import { friendly } from '@/lib/mediaClient';
import type { Couple, User } from '@/lib/types';
import { Avatar } from './Avatar';

type PostKind = 'post' | 'reel' | 'wish' | 'announcement';
type Post = {
  id: string;
  author: { id: string; username: string; displayName: string };
  kind: PostKind;
  text: string;
  mediaId: string | null;
  mediaMime: string | null;
  likes: number;
  comments: number;
  liked: boolean;
  createdAt: string;
};
type Comment = { id: string; author: { id: string; username: string; displayName: string }; text: string; createdAt: string };
type DiscoveredCouple = { id: string; name: string };
type JoinMessage = { id: string; text: string; createdAt: string; coupleName?: string };

const kinds: { id: 'all' | PostKind; label: string }[] = [
  { id: 'all', label: 'For you' },
  { id: 'reel', label: 'Reels' },
  { id: 'post', label: 'Posts' },
  { id: 'wish', label: 'Wishes' },
  { id: 'announcement', label: 'Announcements' },
];
const postLabels: Record<PostKind, string> = { post: 'Post', reel: 'Reel', wish: 'Wish', announcement: 'Announcement' };
const errorText = (error: unknown) => friendly(error);

function UserAvatar({ name, size = 'md', ring = false }: { name: string; size?: 'sm' | 'md' | 'lg'; ring?: boolean }) {
  const pixels = size === 'sm' ? 36 : size === 'lg' ? 56 : 44;
  return <span className={`inline-grid shrink-0 rounded-full ${ring ? 'ring-2 ring-accent ring-offset-2 ring-offset-surface' : ''}`}><Avatar name={name} size={pixels} /></span>;
}

async function uploadSocialMedia(file: File, mime: string) {
  const { asset } = await api<{ asset: { id: string } }>('/social/media', {
    method: 'POST',
    body: { mime, sizeBytes: file.size },
  });
  const send = () => fetchResponse(`${API_BASE}/api/v1/social/media/${asset.id}/blob`, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${getToken() ?? ''}`,
      'Content-Type': 'application/octet-stream',
    },
    body: file,
  });
  try {
    let response = await send();
    if (response.status === 401 && await tryRefresh()) response = await send();
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      throw new ApiError(response.status, body?.error?.code ?? 'UPLOAD_FAILED', body?.error?.message ?? 'Could not upload this file.');
    }
  } catch (error) {
    try { await api(`/social/media/${asset.id}`, { method: 'DELETE' }); }
    catch (cleanupError) { throw new Error(`${errorText(error)} Upload cleanup failed: ${errorText(cleanupError)}`); }
    throw error;
  }
  return asset.id;
}

function SocialMedia({ id, mime, postKind }: { id: string; mime: string | null; postKind: PostKind }) {
  const [url, setUrl] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const mediaRef = useRef<HTMLDivElement>(null);
  const started = useRef(false);
  const isPhoto = mime?.startsWith('image/') ?? postKind === 'post';

  useEffect(() => {
    return () => { if (url) URL.revokeObjectURL(url); };
  }, [url]);
  const load = useCallback(async () => {
    if (started.current || url) return;
    started.current = true;
    setBusy(true); setErr(null);
    try {
      const fetchBlob = () => fetchResponse(`${API_BASE}/api/v1/social/media/${id}/blob`, {
        headers: { Authorization: `Bearer ${getToken() ?? ''}` },
      });
      let response = await fetchBlob();
      if (response.status === 401 && await tryRefresh()) response = await fetchBlob();
      if (!response.ok) {
        const body: unknown = await response.json().catch(() => null);
        const error = typeof body === 'object' && body !== null && 'error' in body ? body.error : null;
        throw new ApiError(
          response.status,
          typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string'
            ? error.code
            : 'MEDIA_LOAD_FAILED',
          typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string'
            ? error.message
            : 'Could not load this media.',
        );
      }
      const blob = await response.blob();
      setUrl(URL.createObjectURL(new Blob([blob], { type: mime ?? blob.type })));
    } catch (error) { started.current = false; setErr(errorText(error)); }
    finally { setBusy(false); }
  }, [id, mime, url]);

  useEffect(() => {
    if (!isPhoto || url || err || started.current) return;
    const element = mediaRef.current;
    if (!element || !('IntersectionObserver' in window)) { void load(); return; }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) { void load(); observer.disconnect(); }
    }, { rootMargin: '400px 0px' });
    observer.observe(element);
    return () => observer.disconnect();
  }, [err, isPhoto, load, url]);

  const retry = () => { started.current = false; void load(); };

  if (isPhoto) {
    return (
      <div ref={mediaRef} className="overflow-hidden rounded-xl bg-bg">
        {url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={url} alt="Photo attached to post" loading="lazy" className="max-h-[42rem] w-full object-cover" />
        ) : err ? (
          <div className="grid min-h-48 place-content-center gap-2 p-4 text-center text-sm text-red-500">
            <p role="alert">{err}</p><button className="underline" onClick={retry}>Retry photo</button>
          </div>
        ) : (
          <div className="grid min-h-48 place-content-center text-sm text-muted" role="status">{busy ? 'Loading photo…' : 'Photo will load as you scroll'}</div>
        )}
      </div>
    );
  }
  if (err) return <div className="grid gap-1 text-sm text-red-500"><p role="alert">{err}</p><button className="w-fit underline" onClick={retry}>Retry</button></div>;
  if (!url) return <button className="btn-ghost w-full" disabled={busy} onClick={() => void load()}>{busy ? 'Loading reel…' : 'Play reel'}</button>;
  return <video src={url} controls playsInline preload="metadata" className="max-h-[42rem] w-full rounded-xl bg-black" />;
}

function PostCard({ post, user, onChanged }: { post: Post; user: User; onChanged: () => void }) {
  const [comments, setComments] = useState<Comment[] | null>(null);
  const [commentText, setCommentText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const liked = async () => {
    setBusy(true); setErr(null);
    try { await api(`/social/posts/${post.id}/like`, { method: 'PUT', body: { liked: !post.liked } }); onChanged(); }
    catch (error) { setErr(errorText(error)); }
    finally { setBusy(false); }
  };
  const showComments = async () => {
    setErr(null);
    try { setComments((await api<{ comments: Comment[] }>(`/social/posts/${post.id}/comments`)).comments); }
    catch (error) { setErr(errorText(error)); }
  };
  const removeComment = async (id: string) => {
    setErr(null); setNotice(null); setBusy(true);
    try { await api(`/social/comments/${id}`, { method: 'DELETE' }); await showComments(); onChanged(); }
    catch (error) { setErr(errorText(error)); }
    finally { setBusy(false); }
  };
  const submitComment = async (event: FormEvent) => {
    event.preventDefault(); setErr(null); setBusy(true);
    try {
      await api(`/social/posts/${post.id}/comments`, { method: 'POST', body: { text: commentText.trim() } });
      setCommentText('');
      await showComments();
      onChanged();
    } catch (error) { setErr(errorText(error)); }
    finally { setBusy(false); }
  };
  const remove = async () => {
    setErr(null); setBusy(true);
    try { await api(`/social/posts/${post.id}`, { method: 'DELETE' }); onChanged(); }
    catch (error) { setErr(errorText(error)); }
    finally { setBusy(false); }
  };
  const report = async () => {
    setErr(null); setBusy(true);
    try {
      await api('/safety/reports', { method: 'POST', body: {
        category: 'other', target: 'user', username: post.author.username,
        details: `Reported public post ${post.id}.`, evidence: post.text,
      } });
      setNotice('Report sent. Our safety team will review it.');
    } catch (error) { setErr(errorText(error)); }
    finally { setBusy(false); }
  };
  const block = async () => {
    setErr(null); setBusy(true);
    try { await api('/safety/blocks', { method: 'POST', body: { username: post.author.username } }); onChanged(); }
    catch (error) { setErr(errorText(error)); }
    finally { setBusy(false); }
  };

  return (
    <article id={`post-${post.id}`} className="card grid gap-3 overflow-hidden" aria-label={`${postLabels[post.kind]} by ${post.author.displayName}`}>
      <header className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <UserAvatar name={post.author.displayName} size="sm" />
          <div className="min-w-0">
            <p className="truncate font-semibold">{post.author.displayName}</p>
            <p className="truncate text-xs text-muted">@{post.author.username} · {new Date(post.createdAt).toLocaleString()}</p>
          </div>
        </div>
        <span className="shrink-0 rounded-full bg-accent2/10 px-2.5 py-1 text-xs text-accent2">{postLabels[post.kind]}</span>
      </header>
      {post.mediaId && <SocialMedia id={post.mediaId} mime={post.mediaMime} postKind={post.kind} />}
      <p className="whitespace-pre-wrap break-words">{post.text}</p>
      <div className="flex flex-wrap items-center gap-2 border-t border-line pt-2">
        <button className="btn-ghost px-3 py-1.5" disabled={busy} aria-pressed={post.liked} onClick={() => void liked()}>
          <Heart className={`h-4 w-4 ${post.liked ? 'fill-accent text-accent' : ''}`} aria-hidden />{post.likes}
        </button>
        <button className="btn-ghost px-3 py-1.5" onClick={() => comments ? setComments(null) : void showComments()}>
          <MessageCircle className="h-4 w-4" aria-hidden />{post.comments}
        </button>
        {post.author.id === user.id
          ? <button className="btn-ghost ml-auto px-3 py-1.5 text-red-500" disabled={busy} onClick={() => void remove()}><Trash2 className="h-4 w-4" aria-hidden />Delete</button>
          : <div className="ml-auto flex gap-2"><button className="text-xs text-muted underline" disabled={busy} onClick={() => void report()}>Report</button><button className="text-xs text-muted underline" disabled={busy} onClick={() => void block()}>Block</button></div>}
      </div>
      {comments && (
        <section className="grid gap-3 border-t border-line pt-3" aria-label="Comments">
          {comments.length === 0 ? <p className="text-sm text-muted">No comments yet.</p> : comments.map((comment) => (
            <div key={comment.id} className="flex items-start justify-between gap-2 text-sm"><p><strong>{comment.author.displayName}</strong> {comment.text}</p>{comment.author.id === user.id && <button className="shrink-0 text-xs text-muted underline" disabled={busy} onClick={() => void removeComment(comment.id)}>Delete</button>}</div>
          ))}
          <form onSubmit={submitComment} className="flex gap-2">
            <label className="sr-only" htmlFor={`comment-${post.id}`}>Write a comment</label>
            <input id={`comment-${post.id}`} className="input" maxLength={1000} value={commentText} onChange={(event) => setCommentText(event.target.value)} placeholder="Write a comment…" />
            <button className="btn-primary px-3" disabled={busy || !commentText.trim()} aria-label="Send comment"><Send className="h-4 w-4" /></button>
          </form>
        </section>
      )}
      {err && <p role="alert" className="text-sm text-red-500">{err}</p>}
      {notice && <p role="status" className="text-sm text-accent2">{notice}</p>}
    </article>
  );
}

export default function SocialFeed({ user, couple, onOpenSpace }: { user: User; couple: Couple | null; onOpenSpace: () => void }) {
  const [filter, setFilter] = useState<'all' | PostKind>('all');
  const [posts, setPosts] = useState<Post[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [offset, setOffset] = useState(0);
  const [kind, setKind] = useState<PostKind>('post');
  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [feedErr, setFeedErr] = useState<string | null>(null);
  const [requestErr, setRequestErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [couples, setCouples] = useState<DiscoveredCouple[]>([]);
  const [selectedCouple, setSelectedCouple] = useState('');
  const [joinText, setJoinText] = useState('');
  const [inbox, setInbox] = useState<JoinMessage[]>([]);
  const [sent, setSent] = useState<JoinMessage[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const composerRef = useRef<HTMLDivElement>(null);
  const [composerOpen, setComposerOpen] = useState(false);

  const peopleSharing = useMemo(() => {
    const seen = new Set<string>();
    return posts.filter((post) => post.author.id !== user.id).filter((post) => {
      if (seen.has(post.author.id)) return false;
      seen.add(post.author.id);
      return true;
    });
  }, [posts, user.id]);

  const loadFeed = useCallback(async (nextOffset = 0, append = false) => {
    setFeedErr(null);
    try {
      const result = await api<{ posts: Post[]; hasMore: boolean }>('/social/feed', {
        query: { ...(filter === 'all' ? {} : { kind: filter }), offset: nextOffset },
      });
      setPosts((previous) => append ? [...previous, ...result.posts] : result.posts);
      setHasMore(result.hasMore);
      setOffset(nextOffset);
    } catch (error) { setFeedErr(errorText(error)); }
  }, [filter]);

  const loadRequests = useCallback(async () => {
    setRequestErr(null);
    try {
      if (couple?.status === 'active' && couple.members.length === 2) {
        setInbox((await api<{ messages: JoinMessage[] }>('/social/join-messages/inbox')).messages);
      } else {
        const [found, sentMessages] = await Promise.all([
          api<{ couples: DiscoveredCouple[] }>('/social/couples'),
          api<{ messages: JoinMessage[] }>('/social/join-messages/sent'),
        ]);
        setCouples(found.couples);
        setSelectedCouple((current) => current || found.couples[0]?.id || '');
        setSent(sentMessages.messages);
      }
    } catch (error) { setRequestErr(errorText(error)); }
  }, [couple]);

  useEffect(() => {
    void loadFeed();
    const timer = setInterval(() => { void loadFeed(); }, 30000);
    return () => clearInterval(timer);
  }, [loadFeed]);
  useEffect(() => {
    void loadRequests();
    const timer = setInterval(() => { void loadRequests(); }, 30000);
    return () => clearInterval(timer);
  }, [loadRequests]);

  const submitPost = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true); setErr(null); setNotice(null);
    let mediaId: string | null = null;
    try {
      if (file) mediaId = await uploadSocialMedia(file, file.type);
      await api('/social/posts', { method: 'POST', body: { kind, text: text.trim(), ...(mediaId ? { mediaId } : {}) } });
      setText(''); setFile(null);
      if (fileInput.current) fileInput.current.value = '';
      setComposerOpen(false);
      await loadFeed();
    } catch (error) {
      let message = errorText(error);
      if (mediaId) {
        try { await api(`/social/media/${mediaId}`, { method: 'DELETE' }); }
        catch (cleanupError) { message = `${message} Upload cleanup failed: ${errorText(cleanupError)}`; }
      }
      setErr(message);
    } finally { setBusy(false); }
  };

  const sendJoinMessage = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setErr(null); setNotice(null);
    try {
      await api(`/social/couples/${selectedCouple}/messages`, { method: 'POST', body: { text: joinText.trim() } });
      setJoinText('');
      await loadRequests();
      setNotice('Your message was sent anonymously. It does not automatically add you to the couple.');
    } catch (error) { setErr(errorText(error)); }
    finally { setBusy(false); }
  };

  const deleteInboxMessage = async (id: string) => {
    setBusy(true); setErr(null);
    try {
      await api(`/social/join-messages/inbox/${id}`, { method: 'DELETE' });
      setInbox((previous) => previous.filter((message) => message.id !== id));
    } catch (error) { setErr(errorText(error)); }
    finally { setBusy(false); }
  };

  const mediaAccept = kind === 'reel' ? 'video/mp4,video/webm' : 'image/jpeg,image/png,image/webp';
  const openComposer = () => {
    setComposerOpen(true);
    requestAnimationFrame(() => composerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
  };
  const scrollToPost = (postId: string) => document.getElementById(`post-${postId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  return (
    <>
      <main className="mx-auto grid w-full max-w-6xl gap-6 px-3 pb-28 pt-4 sm:px-6 lg:grid-cols-[minmax(0,640px)_300px] lg:justify-center lg:pb-10">
        <div className="grid min-w-0 content-start gap-4">
          <section className="flex items-center justify-between gap-3 px-1" aria-labelledby="social-title">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-accent2">Your community</p>
              <h2 id="social-title" className="text-2xl font-semibold tracking-tight">Moments</h2>
              <p className="text-sm text-muted">Little things are worth sharing.</p>
            </div>
            <button type="button" className="btn-primary shrink-0 rounded-full px-4" onClick={openComposer}><Plus className="h-4 w-4" aria-hidden /><span className="hidden sm:inline">Create</span><span className="sr-only sm:hidden">Create a post</span></button>
          </section>

          <section className="card grid gap-3" aria-label="Create a community post">
            <div ref={composerRef}>
              {!composerOpen ? (
                <div className="flex items-center gap-3">
                  <UserAvatar name={user.displayName || user.username} />
                  <button type="button" className="input flex-1 text-left text-muted" onClick={() => setComposerOpen(true)}>Share a moment with everyone…</button>
                  <button type="button" className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-accent2/10 text-accent2" aria-label="Open post creator" onClick={() => setComposerOpen(true)}><Plus className="h-5 w-5" aria-hidden /></button>
                </div>
              ) : (
                <>
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <h3 className="font-semibold">Create a post</h3>
                    <button type="button" className="text-sm text-muted underline" onClick={() => setComposerOpen(false)}>Close</button>
                  </div>
                  <form className="grid gap-3" onSubmit={submitPost}>
                    <label className="sr-only" htmlFor="post-kind">Post type</label>
                    <select id="post-kind" className="input" value={kind} disabled={busy} onChange={(event) => { setKind(event.target.value as PostKind); setFile(null); if (fileInput.current) fileInput.current.value = ''; }}>
                      {(['post', 'reel', 'wish', 'announcement'] as PostKind[]).map((value) => <option key={value} value={value}>{postLabels[value]}</option>)}
                    </select>
                    <label className="sr-only" htmlFor="post-text">Write your {postLabels[kind].toLowerCase()}</label>
                    <textarea id="post-text" className="input" rows={3} maxLength={2000} required placeholder={kind === 'wish' ? 'Share a wish…' : kind === 'announcement' ? 'Share an announcement…' : kind === 'reel' ? 'Caption your reel…' : 'What would you like to share?'} value={text} onChange={(event) => setText(event.target.value)} />
                    {(kind === 'reel' || kind === 'post') && (
                      <div>
                        <label className="label" htmlFor="post-media">{kind === 'reel' ? 'Video (MP4 or WebM, up to 30 MB)' : 'Photo (JPEG, PNG or WebP, up to 30 MB; optional)'}</label>
                        <input ref={fileInput} id="post-media" className="input" type="file" accept={mediaAccept} required={kind === 'reel'} onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
                      </div>
                    )}
                    {err && <p role="alert" className="text-sm text-red-500">{err}</p>}
                    {notice && <p role="status" className="text-sm text-accent2">{notice}</p>}
                    <button className="btn-primary" disabled={busy || !text.trim() || (kind === 'reel' && !file)}>{busy ? 'Sharing…' : <><Send className="h-4 w-4" aria-hidden />Share {postLabels[kind].toLowerCase()}</>}</button>
                  </form>
                </>
              )}
            </div>
            {err && !composerOpen && <p role="alert" className="text-sm text-red-500">{err}</p>}
            {notice && !composerOpen && <p role="status" className="text-sm text-accent2">{notice}</p>}
          </section>

          <section className="card grid gap-3" aria-label="People sharing">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold">People sharing</h3>
              <span className="text-xs text-muted">From the community</span>
            </div>
            <div className="flex gap-5 overflow-x-auto pb-1">
              <button type="button" className="grid w-14 shrink-0 justify-items-center gap-2 text-center" onClick={openComposer}>
                <span className="relative"><UserAvatar name={user.displayName || user.username} size="lg" /><span className="absolute -bottom-1 -right-1 grid h-5 w-5 place-items-center rounded-full border-2 border-surface bg-accent text-white"><Plus className="h-3 w-3" aria-hidden /></span></span>
                <span className="w-full truncate text-xs">Share yours</span>
              </button>
              {peopleSharing.map((post) => (
                <button key={post.author.id} type="button" className="grid w-14 shrink-0 justify-items-center gap-2 text-center" onClick={() => scrollToPost(post.id)} aria-label={`Jump to ${post.author.displayName}'s latest post`}>
                  <UserAvatar name={post.author.displayName} size="lg" ring />
                  <span className="w-full truncate text-xs">{post.author.displayName}</span>
                </button>
              ))}
              {peopleSharing.length === 0 && <p className="self-center text-sm text-muted">New faces will appear here as people post.</p>}
            </div>
          </section>

          <section className="grid gap-4" aria-label="Social feed">
            <nav className="flex gap-2 overflow-x-auto pb-1" aria-label="Feed filters">
              {kinds.map((item) => <button key={item.id} className={`btn-ghost shrink-0 rounded-full px-4 py-2 ${filter === item.id ? 'border-accent2 bg-accent2/10 text-accent2' : 'bg-surface'}`} aria-pressed={filter === item.id} onClick={() => setFilter(item.id)}>{item.id === 'reel' && <Video className="h-4 w-4" aria-hidden />}{item.label}</button>)}
            </nav>
            {feedErr && <p role="alert" className="card text-sm text-red-500">{feedErr} <button className="ml-2 underline" onClick={() => void loadFeed()}>Retry</button></p>}
            {posts.length === 0 && !feedErr
              ? <p className="card text-center text-sm text-muted">Nothing here yet. Be the first to share something.</p>
              : posts.map((post) => <PostCard key={post.id} post={post} user={user} onChanged={() => void loadFeed(0)} />)}
            {hasMore && <button className="btn-ghost bg-surface" onClick={() => void loadFeed(offset + 30, true)}>Load more</button>}
          </section>

          {couple?.status === 'active' && couple.members.length === 2 ? (
            <section className="card grid gap-3" aria-labelledby="anonymous-inbox">
              <h2 id="anonymous-inbox" className="font-medium">Anonymous join-interest messages</h2>
              <p className="text-sm text-muted">People can send your couple a message, but it never adds anyone to your room. You can turn messages off in Room settings.</p>
              {!couple.acceptJoinMessages && <p className="text-sm text-muted">Your couple is not accepting new messages.</p>}
              {requestErr && <p role="alert" className="text-sm text-red-500">{requestErr} <button className="ml-2 underline" onClick={() => void loadRequests()}>Retry</button></p>}
              {inbox.length === 0 && !requestErr ? <p className="text-sm text-muted">No messages yet.</p> : inbox.map((message) => (
                <article key={message.id} className="rounded-xl border border-line p-3">
                  <div className="flex items-start justify-between gap-2"><p className="text-xs text-muted">Anonymous · {new Date(message.createdAt).toLocaleString()}</p><button className="text-xs text-muted underline" disabled={busy} onClick={() => void deleteInboxMessage(message.id)}>Remove</button></div>
                  <p className="mt-2 whitespace-pre-wrap">{message.text}</p>
                </article>
              ))}
            </section>
          ) : couple ? null : (
            <section className="card grid gap-3" aria-labelledby="join-couple">
              <h2 id="join-couple" className="font-medium">Send an anonymous join-interest message</h2>
              <p className="text-sm text-muted">Your username is not shown to the couple. This is an inquiry only and does not add you to their room.</p>
              {requestErr && <p role="alert" className="text-sm text-red-500">{requestErr} <button className="ml-2 underline" onClick={() => void loadRequests()}>Retry</button></p>}
              {couples.length === 0 && !requestErr ? <p className="text-sm text-muted">No couples are accepting messages right now.</p> : couples.length > 0 && (
                <form className="grid gap-3" onSubmit={sendJoinMessage}>
                  <label className="label" htmlFor="target-couple">Choose a couple</label>
                  <select id="target-couple" className="input" value={selectedCouple} onChange={(event) => setSelectedCouple(event.target.value)}>
                    {couples.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                  </select>
                  <label className="label" htmlFor="join-text">Message</label>
                  <textarea id="join-text" className="input" rows={3} maxLength={1000} required value={joinText} onChange={(event) => setJoinText(event.target.value)} />
                  <button className="btn-ghost" disabled={busy || !joinText.trim()}><Send className="h-4 w-4" aria-hidden />Send anonymously</button>
                </form>
              )}
              {sent.length > 0 && <div className="grid gap-2 border-t border-line pt-3"><h3 className="text-sm font-medium">Messages you sent</h3>{sent.map((message) => <p key={message.id} className="text-sm text-muted"><strong>{message.coupleName}:</strong> {message.text}</p>)}</div>}
            </section>
          )}
        </div>

        <aside className="hidden space-y-4 lg:sticky lg:top-4 lg:block lg:self-start">
          <section className="card grid justify-items-center gap-2 text-center">
            <UserAvatar name={user.displayName || user.username} size="lg" />
            <div><p className="font-semibold">{user.displayName || user.username}</p><p className="text-sm text-muted">@{user.username}</p></div>
            <p className="text-sm text-muted">Share posts, reels, wishes, and announcements with the community.</p>
            <button type="button" className="btn-ghost w-full" onClick={openComposer}><Plus className="h-4 w-4" aria-hidden />Create a post</button>
          </section>
          <section className="card grid gap-3">
            <div><p className="font-semibold">Your private space</p><p className="mt-1 text-sm text-muted">Chat, share memories, and make something together.</p></div>
            <button type="button" className="btn-primary w-full" onClick={onOpenSpace}>Open Our Space</button>
          </section>
          {couple?.status === 'active' && couple.members.length === 2 && <p className="px-2 text-xs leading-5 text-muted">Your community posts are public to signed-in users. Private couple messages stay in Our Space.</p>}
        </aside>
      </main>
      <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-line bg-surface/95 px-2 pt-2 shadow-soft backdrop-blur md:hidden" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }} aria-label="Main navigation">
        <button type="button" className={`grid justify-items-center gap-1 py-1 text-xs ${filter === 'all' ? 'text-accent2' : 'text-muted'}`} aria-current={filter === 'all' ? 'page' : undefined} onClick={() => { setFilter('all'); window.scrollTo({ top: 0, behavior: 'smooth' }); }}><HomeIcon className="h-5 w-5" aria-hidden />Home</button>
        <button type="button" className={`grid justify-items-center gap-1 py-1 text-xs ${filter === 'reel' ? 'text-accent2' : 'text-muted'}`} aria-pressed={filter === 'reel'} onClick={() => { setFilter('reel'); window.scrollTo({ top: 0, behavior: 'smooth' }); }}><Video className="h-5 w-5" aria-hidden />Reels</button>
        <button type="button" className="grid justify-items-center gap-1 py-1 text-xs text-muted" onClick={openComposer}><Plus className="h-5 w-5" aria-hidden />Create</button>
        <button type="button" className="grid justify-items-center gap-1 py-1 text-xs text-muted" onClick={onOpenSpace}><UserRound className="h-5 w-5" aria-hidden />Our Space</button>
      </nav>
    </>
  );
}
