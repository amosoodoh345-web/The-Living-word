import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SONGS } from './data/lifeosContent';
import { VERIFIED_PUBLIC_DOMAIN_SONG } from './data/verifiedMusic';
import { supabase } from './lib/supabase';
import './WorshipCentre.css';

const CATEGORIES = ['All music','Nigerian Gospel','African Gospel','International Gospel','Contemporary Worship','Traditional Hymns','Praise and Thanksgiving','Gospel Instrumentals','Worship Sessions','Christian Choir Music'];
const GENRES = ['Traditional Hymn','Contemporary Worship','Gospel','Choir','Instrumental'];
const RIGHTS_BASIS = ['permission','public_domain','cc0','cc_by','cc_by_sa','other'];
const MAX_AUDIO_BYTES = 50 * 1024 * 1024;
const DEFAULT_COLLECTION = { id:'f7e00000-0000-4000-8000-000000000004', title:'Vintage Hymn Harmony', description:'A real CC0 Christian hymn recording, with creator and rights source credited.', premium:false };
const duration = (seconds) => `${Math.floor((seconds || 0) / 60)}:${String((seconds || 0) % 60).padStart(2,'0')}`;
const localKey = 'shekina-worship-player-v1';
const normalizeSongs = (rows) => {
  const saved = rows.map((song) => ({
    ...song,
    artist_name:song.artist?.name || song.artist_name,
    album_name:song.album?.title || song.album_name,
    isPersisted:true
  }));
  return saved.some((song) => song.id === VERIFIED_PUBLIC_DOMAIN_SONG.id)
    ? saved
    : [VERIFIED_PUBLIC_DOMAIN_SONG, ...saved];
};
const groupCollectionSongs = (rows) => rows.reduce((map,row) => {
  (map[row.collection_id] ||= []).push(row.song_id);
  return map;
},{});

export default function WorshipCentrePage({ session }) {
  const audioRef = useRef(null);
  const userId = session?.user?.id;
  const [songs, setSongs] = useState([VERIFIED_PUBLIC_DOMAIN_SONG]);
  const [genres, setGenres] = useState(GENRES.map((name) => ({ name })));
  const [playlists, setPlaylists] = useState([]);
  const [playlistSongs, setPlaylistSongs] = useState({});
  const [favourites, setFavourites] = useState([]);
  const [history, setHistory] = useState([]);
  const [submissions, setSubmissions] = useState([]);
  const [reports, setReports] = useState([]);
  const [collections, setCollections] = useState([DEFAULT_COLLECTION]);
  const [collectionSongs, setCollectionSongs] = useState({ [DEFAULT_COLLECTION.id]:[VERIFIED_PUBLIC_DOMAIN_SONG.id] });
  const [moderator, setModerator] = useState(false);
  const [page, setPage] = useState('home');
  const [category, setCategory] = useState('All music');
  const [genreFilter, setGenreFilter] = useState('All genres');
  const [languageFilter, setLanguageFilter] = useState('All languages');
  const [artistFilter, setArtistFilter] = useState('');
  const [selectedCollection, setSelectedCollection] = useState('');
  const [query, setQuery] = useState('');
  const [currentId, setCurrentId] = useState(null);
  const [playing, setPlaying] = useState(false);
  const [playerStatus, setPlayerStatus] = useState('idle');
  const [playerError, setPlayerError] = useState('');
  const [progress, setProgress] = useState(0);
  const [durationSeconds, setDurationSeconds] = useState(0);
  const [volume, setVolume] = useState(0.8);
  const [shuffle, setShuffle] = useState(false);
  const [repeat, setRepeat] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [playlistName, setPlaylistName] = useState('');
  const [selectedPlaylist, setSelectedPlaylist] = useState('');
  const [recommendation, setRecommendation] = useState({ title:'', artist:'', note:'' });
  const [songDraft, setSongDraft] = useState({ title:'', artist:'', album:'', category:'Contemporary Worship', genre:'Contemporary Worship', language:'English', audio_url:'', artwork_url:'', duration_seconds:'', rights_basis:'permission', rights_source_url:'', rights_attribution:'', premium:false, offline_allowed:false });
  const [audioFile, setAudioFile] = useState(null);
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [collectionDraft, setCollectionDraft] = useState({ title:'', description:'', premium:false, song_id:'' });
  const [communityPosts, setCommunityPosts] = useState([]);
  const [communityComments, setCommunityComments] = useState({});
  const [communityReactions, setCommunityReactions] = useState([]);
  const [communityDraft, setCommunityDraft] = useState({ post_type:'worship', body:'' });
  const [commentDrafts, setCommentDrafts] = useState({});
  const [isOnline, setIsOnline] = useState(navigator.onLine);

  const loadCommunity = useCallback(async () => {
    if (!supabase) return [];
    const postResult = await supabase.from('community_posts').select('*').in('post_type',['worship','testimony']).order('created_at',{ascending:false}).limit(50);
    if (postResult.error) return [postResult.error.message];
    const posts = postResult.data || [];
    setCommunityPosts(posts);
    const visibleIds = posts.filter((post) => post.visibility === 'public' && post.status === 'approved').map((post) => post.id);
    if (!visibleIds.length) {
      setCommunityComments({});
      setCommunityReactions([]);
      return [];
    }
    const [commentResult,reactionResult] = await Promise.all([
      supabase.from('community_comments').select('*').in('post_id',visibleIds).eq('status','approved').order('created_at'),
      supabase.from('community_reactions').select('post_id,user_id,reaction').in('post_id',visibleIds)
    ]);
    if (commentResult.data) {
      setCommunityComments(commentResult.data.reduce((map,comment) => {
        (map[comment.post_id] ||= []).push(comment);
        return map;
      },{}));
    }
    if (reactionResult.data) setCommunityReactions(reactionResult.data);
    return [commentResult.error?.message,reactionResult.error?.message].filter(Boolean);
  },[]);

  const load = useCallback(async () => {
    if (!supabase) return;
    setError('');
    if (!userId) {
      const [catalogue,featured,genreResult] = await Promise.all([
        supabase.from('worship_songs').select('*,artist:worship_artists(name),album:worship_albums(title),genre:worship_genres(name)').order('title'),
        supabase.from('worship_collections').select('*').eq('published',true).eq('premium',false).order('title'),
        supabase.from('worship_genres').select('name').order('name')
      ]);
      if (catalogue.data) setSongs(normalizeSongs(catalogue.data));
      if (featured.data) setCollections(featured.data.length ? featured.data : [DEFAULT_COLLECTION]);
      if (genreResult.data?.length) setGenres(genreResult.data);
      const collectionResult = featured.data?.length
        ? await supabase.from('worship_collection_songs').select('collection_id,song_id,position').in('collection_id',featured.data.map((item) => item.id)).order('position')
        : null;
      if (collectionResult?.data) setCollectionSongs(groupCollectionSongs(collectionResult.data));
      const communityErrors = await loadCommunity();
      const failed = [catalogue.error,featured.error,genreResult.error,collectionResult?.error].find(Boolean);
      setError(failed ? `${failed.message} Apply the Worship Centre migration if this database is not upgraded.` : communityErrors.length ? `Worship community data could not be loaded: ${communityErrors[0]}` : '');
      return;
    }
    const result = await Promise.all([
      supabase.from('worship_songs').select('*,artist:worship_artists(name),album:worship_albums(title),genre:worship_genres(name)').order('title'),
      supabase.from('worship_playlists').select('*').order('created_at'),
      supabase.from('worship_favourites').select('song_id').eq('user_id', userId),
      supabase.from('worship_history').select('song_id,played_at').eq('user_id', userId).order('played_at',{ascending:false}).limit(24),
      supabase.from('worship_submissions').select('*').eq('user_id', userId).order('created_at',{ascending:false}),
      supabase.from('worship_collections').select('*').eq('published',true).order('title'),
      supabase.rpc('is_moderator'),
      supabase.from('worship_genres').select('name').order('name')
    ]);
    const errors = result.map((entry) => entry.error?.message).filter(Boolean);
    if (result[0].data) setSongs(normalizeSongs(result[0].data));
    if (result[1].data) {
      setPlaylists(result[1].data);
      if (result[1].data.length) {
        const rows = await supabase.from('worship_playlist_songs').select('playlist_id,song_id,position').in('playlist_id',result[1].data.map((p) => p.id)).order('position');
        if (rows.data) setPlaylistSongs(rows.data.reduce((map,row) => { (map[row.playlist_id] ||= []).push(row.song_id); return map; },{}));
        if (rows.error) errors.push(rows.error.message);
      }
    }
    if (result[2].data) setFavourites(result[2].data.map((x) => x.song_id));
    if (result[3].data) setHistory(result[3].data);
    if (result[4].data) setSubmissions(result[4].data);
    if (result[5].data) setCollections(result[5].data.length ? result[5].data : [DEFAULT_COLLECTION]);
    if (result[5].data?.length) {
      const collectionResult = await supabase.from('worship_collection_songs').select('collection_id,song_id,position').in('collection_id',result[5].data.map((item) => item.id)).order('position');
      if (collectionResult.data) setCollectionSongs(groupCollectionSongs(collectionResult.data));
      if (collectionResult.error) errors.push(collectionResult.error.message);
    }
    if (result[7].data?.length) setGenres(result[7].data);
    setModerator(Boolean(result[6].data));
    if (result[6].data) {
      const pending = await supabase.from('worship_submissions').select('*').eq('status','pending').order('created_at');
      if (pending.data) setSubmissions(pending.data);
      if (pending.error) errors.push(pending.error.message);
      const reportsResult = await supabase.from('worship_reports').select('*').eq('status','open').order('created_at');
      if (reportsResult.data) setReports(reportsResult.data);
      if (reportsResult.error) errors.push(reportsResult.error.message);
    }
    const communityErrors = await loadCommunity();
    if (communityErrors.length) errors.push(...communityErrors);
    setError(errors.length ? `${errors[0]} Apply the Worship Centre migration if this database is not upgraded.` : '');
  },[userId,loadCommunity]);
  useEffect(() => { void load(); },[load]);
  useEffect(() => { const online=()=>setIsOnline(true); const offline=()=>setIsOnline(false); window.addEventListener('online',online); window.addEventListener('offline',offline); return()=>{window.removeEventListener('online',online);window.removeEventListener('offline',offline);}; },[]);
  useEffect(() => {
    try {
      const saved=JSON.parse(localStorage.getItem(localKey)||'{}');
      if(saved.volume !== undefined) {
        if(typeof saved.volume !== 'number' || !Number.isFinite(saved.volume) || saved.volume < 0 || saved.volume > 1) throw new Error('Saved volume must be between 0 and 1.');
        setVolume(saved.volume);
      }
      if(saved.repeat !== undefined) {
        if(typeof saved.repeat !== 'boolean') throw new Error('Saved repeat setting is invalid.');
        setRepeat(saved.repeat);
      }
      if(saved.shuffle !== undefined) {
        if(typeof saved.shuffle !== 'boolean') throw new Error('Saved shuffle setting is invalid.');
        setShuffle(saved.shuffle);
      }
    } catch (settingsError) {
      setError(`Player settings could not be loaded: ${settingsError.message}`);
    }
  },[]);
  useEffect(() => {
    try {
      localStorage.setItem(localKey,JSON.stringify({volume,repeat,shuffle}));
      if(audioRef.current) audioRef.current.volume=volume;
    } catch (settingsError) {
      setError(`Player settings could not be saved: ${settingsError.message}`);
    }
  },[volume,repeat,shuffle]);

  const visibleSongs = useMemo(() => songs.filter((song) => {
    const songGenre = song.genre?.name || song.genre_name || '';
    const collectionIds = selectedCollection ? collectionSongs[selectedCollection] || (selectedCollection === DEFAULT_COLLECTION.id ? [VERIFIED_PUBLIC_DOMAIN_SONG.id] : []) : null;
    return (category==='All music'||song.category===category)
      && (genreFilter==='All genres'||songGenre===genreFilter)
      && (languageFilter==='All languages'||song.language===languageFilter)
      && (!artistFilter||song.artist_name===artistFilter)
      && (!selectedCollection||collectionIds.includes(song.id))
      && `${song.title} ${song.artist_name||''} ${song.album_name||''} ${song.category} ${song.language||''} ${songGenre}`.toLowerCase().includes(query.toLowerCase());
  }),[songs,category,genreFilter,languageFilter,artistFilter,selectedCollection,collectionSongs,query]);
  const current = songs.find((song) => song.id===currentId) || null;
  const play = async (song) => {
    if (!song?.audio_url) { setPlayerError(`“${song?.title || 'This song'}” has no authorised recording configured.`); setPlayerStatus('error'); return; }
    const media=audioRef.current;
    if (!media) { setPlayerError('The audio player is unavailable in this browser.'); setPlayerStatus('error'); return; }
    setCurrentId(song.id); setProgress(0); setDurationSeconds(0); setPlayerError(''); setPlayerStatus('loading'); setNotice('');
    media.pause();
    media.src=song.audio_url;
    media.volume=volume;
    media.load();
    let playbackStarted=false;
    try {
      await media.play();
      setPlaying(true);
      setPlayerStatus('ready');
      playbackStarted=true;
    } catch (playError) {
      setPlaying(false);
      setPlayerStatus('error');
      setPlayerError(playError?.message || 'Playback could not start. Check the recording and browser audio permissions.');
    }
    if (playbackStarted && userId && song.isPersisted) {
      const {error:historyError}=await supabase.from('worship_history').insert({user_id:userId,song_id:song.id});
      if(historyError)setError(`Listening history could not be saved: ${historyError.message}`);
      else setHistory((previous)=>[{song_id:song.id,played_at:new Date().toISOString()},...previous.filter((entry)=>entry.song_id!==song.id)].slice(0,24));
    }
  };
  const togglePlayback = async () => {
    const media=audioRef.current;
    if(!media || !current?.audio_url) { setPlayerError('Select an authorised recording to play.'); setPlayerStatus('error'); return; }
    try {
      if(media.paused) {
        if(media.ended)media.currentTime=0;
        setPlayerStatus('loading');
        await media.play();
      } else media.pause();
    } catch (playError) {
      setPlayerStatus('error');
      setPlayerError(playError?.message || 'Playback could not start. Check browser audio permissions.');
    }
  };
  const move = (direction) => {
    if(!songs.length)return;
    const queue=visibleSongs.some((song)=>song.id===currentId)?visibleSongs:songs;
    const index=Math.max(0,queue.findIndex((song)=>song.id===currentId));
    if(shuffle&&queue.length>1){
      const candidates=queue.filter((song)=>song.id!==currentId);
      void play(candidates[Math.floor(Math.random()*candidates.length)]);
      return;
    }
    void play(queue[(index+direction+queue.length)%queue.length]);
  };
  const toggleFavourite = async (song) => {
    if(!userId)return setNotice('Sign in to save favourites to your account.');
    if(!song.isPersisted)return setNotice('This bundled sample can be played; account favourites sync after the music migration is applied.');
    const has=favourites.includes(song.id);
    const res=has ? await supabase.from('worship_favourites').delete().eq('user_id',userId).eq('song_id',song.id) : await supabase.from('worship_favourites').insert({user_id:userId,song_id:song.id});
    if(res.error)setError(res.error.message);
    else { setFavourites((old)=>has?old.filter((id)=>id!==song.id):[...old,song.id]); setNotice(has?'Removed from favourites.':'Added to favourites.'); }
  };
  const createPlaylist = async (event) => { event.preventDefault(); if(!userId) return setNotice('Sign in to create a synced playlist.'); const result=await supabase.from('worship_playlists').insert({user_id:userId,name:playlistName.trim()}).select().single(); if(result.error) setError(result.error.message); else {setPlaylistName('');setNotice('Playlist created.');await load();} };
  const renamePlaylist = async (playlist) => { const name=window.prompt('Playlist name',playlist.name); if(!name?.trim()) return; const {error:err}=await supabase.from('worship_playlists').update({name:name.trim(),updated_at:new Date().toISOString()}).eq('id',playlist.id); if(err)setError(err.message);else await load(); };
  const deletePlaylist = async (playlist) => { const {error:err}=await supabase.from('worship_playlists').delete().eq('id',playlist.id);if(err)setError(err.message);else{if(selectedPlaylist===playlist.id)setSelectedPlaylist('');await load();} };
  const addToPlaylist = async (songId,playlistId) => {
    const song=songs.find((item)=>item.id===songId);
    if(!song?.isPersisted)return setNotice('This track is not in the connected catalogue yet; apply the music migration to sync it to a playlist.');
    const {error:err}=await supabase.from('worship_playlist_songs').insert({song_id:songId,playlist_id:playlistId,position:(playlistSongs[playlistId]?.length||0)});
    if(err)setError(err.message);else{setNotice('Song added to playlist.');await load();}
  };
  const removeFromPlaylist = async (songId,playlistId) => { const {error:err}=await supabase.from('worship_playlist_songs').delete().eq('song_id',songId).eq('playlist_id',playlistId);if(err)setError(err.message);else await load(); };
  const addSong = async (event) => {
    event.preventDefault();
    if(!supabase)return setError('Supabase is not configured; the recording was not uploaded.');
    if(!rightsConfirmed)return setError('Confirm that you have the rights to publish and stream this recording.');
    if(songDraft.rights_basis!=='permission'&&!songDraft.rights_source_url.trim())return setError('Provide the public rights or license source for this recording.');
    if(songDraft.rights_attribution.trim().length>500)return setError('Keep recording attribution under 500 characters.');
    if(!audioFile&&!songDraft.audio_url.trim())return setError('Select an audio file or enter its authorised audio URL.');
    if(audioFile&&songDraft.audio_url.trim())return setError('Use either an uploaded file or an external audio URL, not both.');
    if(songDraft.audio_url.trim()&&!songDraft.audio_url.trim().startsWith('https://'))return setError('Use a secure HTTPS audio URL.');
    if(songDraft.rights_source_url.trim()&&!songDraft.rights_source_url.trim().startsWith('https://'))return setError('Use a secure HTTPS rights source URL.');
    if(audioFile&&(audioFile.size>MAX_AUDIO_BYTES||!['audio/mpeg','audio/ogg','audio/wav','audio/mp4','audio/webm'].includes(audioFile.type)))return setError('Choose an MP3, Ogg, WAV, MP4-audio, or WebM-audio file under 50 MB.');
    let uploadedPath='';
    const cleanupUpload=async()=>{
      if(!uploadedPath)return '';
      const {error:removeError}=await supabase.storage.from('worship-audio').remove([uploadedPath]);
      return removeError?.message||'';
    };
    let audioUrl=songDraft.audio_url.trim()||null;
    if(audioFile){
      const extension=audioFile.name.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g,'')||'audio';
      const fileId=window.crypto?.randomUUID?.()||`${Date.now()}-${Math.random().toString(36).slice(2)}`;
      uploadedPath=`${fileId}.${extension}`;
      const {error:uploadError}=await supabase.storage.from('worship-audio').upload(uploadedPath,audioFile,{cacheControl:'3600',upsert:false,contentType:audioFile.type});
      if(uploadError)return setError(`Audio upload failed: ${uploadError.message}`);
      audioUrl=supabase.storage.from('worship-audio').getPublicUrl(uploadedPath).data.publicUrl;
    }
    let artistId=null,albumId=null;
    if(songDraft.artist.trim()){
      const artist=await supabase.from('worship_artists').insert({name:songDraft.artist.trim()}).select('id').single();
      if(artist.error){const cleanupError=await cleanupUpload();return setError(`${artist.error.message}${cleanupError?` Audio cleanup failed: ${cleanupError}`:''}`);}
      artistId=artist.data.id;
    }
    if(songDraft.album.trim()){
      const album=await supabase.from('worship_albums').insert({title:songDraft.album.trim(),artist_id:artistId}).select('id').single();
      if(album.error){const cleanupError=await cleanupUpload();return setError(`${album.error.message}${cleanupError?` Audio cleanup failed: ${cleanupError}`:''}`);}
      albumId=album.data.id;
    }
    const genre=await supabase.from('worship_genres').select('id').eq('name',songDraft.genre).maybeSingle();
    if(genre.error){const cleanupError=await cleanupUpload();return setError(`${genre.error.message}${cleanupError?` Audio cleanup failed: ${cleanupError}`:''}`);}
    const result=await supabase.from('worship_songs').insert({
      title:songDraft.title.trim(),artist_id:artistId,album_id:albumId,genre_id:genre.data?.id||null,
      category:songDraft.category,language:songDraft.language.trim()||'English',audio_url:audioUrl,
      artwork_url:songDraft.artwork_url||null,duration_seconds:songDraft.duration_seconds?Number(songDraft.duration_seconds):null,
      rights_basis:songDraft.rights_basis,rights_source_url:songDraft.rights_source_url.trim()||null,
      rights_attribution:songDraft.rights_attribution.trim(),premium:false,offline_allowed:songDraft.offline_allowed,published:true
    });
    if(result.error){const cleanupError=await cleanupUpload();return setError(`${result.error.message}${cleanupError?` Audio cleanup failed: ${cleanupError}`:''}`);}
    setSongDraft({title:'',artist:'',album:'',category:'Contemporary Worship',genre:'Contemporary Worship',language:'English',audio_url:'',artwork_url:'',duration_seconds:'',rights_basis:'permission',rights_source_url:'',rights_attribution:'',premium:false,offline_allowed:false});
    setAudioFile(null);
    setRightsConfirmed(false);
    setNotice('Licensed recording added to the worship catalogue.');
    await load();
  };
  const submitRecommendation = async (event) => { event.preventDefault(); if(!userId)return setNotice('Sign in to recommend a worship song.'); const {error:err}=await supabase.from('worship_submissions').insert({user_id:userId,...recommendation,status:'pending'});if(err)setError(err.message);else{setRecommendation({title:'',artist:'',note:''});setNotice('Recommendation sent for moderator review.');await load();} };
  const createCollection = async (event) => {
    event.preventDefault();
    const {song_id,...collection}=collectionDraft;
    const result=await supabase.from('worship_collections').insert({...collection,published:true}).select('id').single();
    if(result.error)return setError(result.error.message);
    if(song_id){
      const {error:linkError}=await supabase.from('worship_collection_songs').insert({collection_id:result.data.id,song_id,position:1});
      if(linkError)return setError(`Collection was created, but its song could not be added: ${linkError.message}`);
    }
    setCollectionDraft({title:'',description:'',premium:false,song_id:''});
    setNotice('Worship collection created.');
    await load();
  };
  const reportSong = async (song) => { if(!userId)return setNotice('Sign in to report a song.'); const reason=window.prompt('What should the worship team review?');if(!reason?.trim())return;const {error:err}=await supabase.from('worship_reports').insert({user_id:userId,song_id:song.id,reason:reason.trim()});if(err)setError(err.message);else setNotice('Report sent to moderators.'); };
  const shareSongToCommunity = (song) => {
    if(!userId)return setNotice('Sign in to share a song with the worship community.');
    setCommunityDraft({post_type:'worship',body:`I’m listening to “${song.title}” by ${song.artist_name||'the credited artist'} in LIFEOS.`});
    setPage('community');
  };
  const createWorshipPost = async (event) => {
    event.preventDefault();
    if(!userId)return setError('Sign in to post in the worship community.');
    const body=communityDraft.body.trim();
    if(!body)return setError('Write a worship discussion or praise report first.');
    const {error:postError}=await supabase.from('community_posts').insert({user_id:userId,post_type:communityDraft.post_type,visibility:'public',status:'pending',body});
    if(postError)return setError(postError.message);
    setCommunityDraft({post_type:'worship',body:''});
    setNotice('Your post was sent for moderator review.');
    await load();
  };
  const addWorshipComment = async (event,post) => {
    event.preventDefault();
    if(!userId)return setError('Sign in to comment in the worship community.');
    const body=commentDrafts[post.id]?.trim();
    if(!body)return setError('Write a comment before submitting.');
    const {error:commentError}=await supabase.from('community_comments').insert({post_id:post.id,user_id:userId,body});
    if(commentError)return setError(commentError.message);
    setCommentDrafts((drafts)=>({...drafts,[post.id]:''}));
    await load();
  };
  const toggleWorshipReaction = async (post,reaction) => {
    if(!userId)return setError('Sign in to react to worship community posts.');
    const exists=communityReactions.some((item)=>item.post_id===post.id&&item.user_id===userId&&item.reaction===reaction);
    const result=exists
      ? await supabase.from('community_reactions').delete().eq('post_id',post.id).eq('user_id',userId).eq('reaction',reaction)
      : await supabase.from('community_reactions').insert({post_id:post.id,user_id:userId,reaction});
    if(result.error)return setError(result.error.message);
    await load();
  };
  const libraryList = (list, opts={}) => <div className="wc-song-list">{list.map((song) => <article className="wc-song-row" key={song.id}><button className="wc-cover" onClick={()=>void play(song)} aria-label={`Play ${song.title}`}>{song.artwork_url?<img src={song.artwork_url} alt=""/>:<span>♫</span>}</button><div className="wc-song-info"><strong>{song.title}</strong><span>{song.artist_name||'Artist details pending'} · {song.album_name||song.category}</span>{song.rights_attribution&&(song.rights_source_url?<a href={song.rights_source_url} target="_blank" rel="noreferrer">{song.rights_attribution}</a>:<small>{song.rights_attribution}</small>)}</div><span className="wc-duration">{song.duration_seconds?duration(song.duration_seconds):'—'}</span><button className="wc-icon" onClick={()=>void play(song)} aria-label={`Play ${song.title}`}>{song.audio_url?'▶':'○'}</button><button className={`wc-icon ${favourites.includes(song.id)?'fav':''}`} onClick={()=>void toggleFavourite(song)} aria-label={favourites.includes(song.id)?'Remove favourite':'Add favourite'}>♡</button>{song.isPersisted&&playlists.length>0&&<select className="wc-add-select" aria-label={`Add ${song.title} to a playlist`} defaultValue="" onChange={(e)=>{if(e.target.value)addToPlaylist(song.id,e.target.value);e.target.value='';}}><option value="">+ Playlist</option>{playlists.map((p)=><option key={p.id} value={p.id}>{p.name}</option>)}</select>}<button className="wc-icon" onClick={()=>shareSongToCommunity(song)} aria-label={`Share ${song.title} with the worship community`}>↗</button>{opts.report&&song.isPersisted&&<button className="wc-icon" onClick={()=>void reportSong(song)} aria-label={`Report ${song.title}`}>!</button>}</article>)}</div>;

  const staticCatalog=SONGS;
  const artists=[...new Map(songs.filter((song)=>song.artist_name).map((song)=>[song.artist_name,{name:song.artist_name,albums:[...new Set(songs.filter((item)=>item.artist_name===song.artist_name).map((item)=>item.album_name).filter(Boolean))],songCount:songs.filter((item)=>item.artist_name===song.artist_name).length}])).values()];
  const languages=[...new Set(songs.map((song)=>song.language).filter(Boolean))].sort();
  const publicWorshipPosts=communityPosts.filter((post)=>post.visibility==='public'&&post.status==='approved');
  const ownPendingPosts=communityPosts.filter((post)=>post.user_id===userId&&post.status!=='approved');
  const endPlayback = () => {
    if(repeat&&audioRef.current){
      audioRef.current.currentTime=0;
      void audioRef.current.play().catch((playError)=>{
        setPlayerStatus('error');
        setPlayerError(playError?.message||'The recording could not be replayed.');
      });
    }else move(1);
  };
  return (
    <main className="content-page worship-centre">
      <header className="wc-header">
        <div><p className="wc-eyebrow">SHEKINA · THE LIVING WORD</p><h1>Worship Centre</h1><p>Discover licensed praise, worship, and Christian music.</p></div>
        <span className={`wc-online ${isOnline?'':'offline'}`}>{isOnline?'● Online':'● Offline'}</span>
      </header>
      <nav className="wc-tabs" aria-label="Worship Centre">
        {[['home','Discover'],['library','Library'],['artists','Artists'],['playlists','Playlists'],['favourites','Favourites'],['history','Recently played'],['community','Community']].map(([id,label])=><button key={id} onClick={()=>setPage(id)} className={page===id?'active':''}>{label}</button>)}
        {moderator&&<button onClick={()=>setPage('admin')} className={page==='admin'?'active':''}>Manage</button>}
      </nav>
      {error&&<p className="wc-message error" role="alert">{error}</p>}
      {notice&&<p className="wc-message" role="status">{notice}</p>}
      {page==='home'&&<>
        <section className="wc-hero">
          <div><p className="wc-eyebrow">A SPACE FOR PRAISE</p><h2>Let every breath become worship.</h2><p>Listen to cleared recordings, find artists, and share praise with the community.</p><button className="wc-gold-button" onClick={()=>setPage('library')}>Explore worship library →</button></div>
          <span aria-hidden="true">♫</span>
        </section>
        <div className="wc-home-grid">
          <section className="wc-panel">
            <div className="wc-panel-head"><div><p className="wc-eyebrow">FEATURED COLLECTIONS</p><h2>Choose a listening moment</h2></div></div>
            <div className="wc-collections">{collections.slice(0,8).map((collection)=><button key={collection.id} className="wc-collection" onClick={()=>{setSelectedCollection(collection.id);setCategory('All music');setArtistFilter('');setPage('library');}}>
              <span className="wc-collection-art">♫</span><strong>{collection.title}</strong><small>{collectionSongs[collection.id]?.length||0} cleared tracks</small>
            </button>)}</div>
          </section>
          <section className="wc-panel">
            <p className="wc-eyebrow">RECENTLY PLAYED</p><h2>Return to worship</h2>
            {history.length?libraryList(history.map((entry)=>songs.find((song)=>song.id===entry.song_id)).filter(Boolean).slice(0,5)):<p className="wc-empty">Your listening history appears here after an authorised recording plays.</p>}
            <p className="wc-eyebrow wc-spaced">BROWSE BY CATEGORY</p>
            <div className="wc-chips">{CATEGORIES.slice(1).map((item)=><button key={item} onClick={()=>{setSelectedCollection('');setCategory(item);setPage('library');}}>{item}</button>)}</div>
          </section>
        </div>
        <section className="wc-panel wc-spaced">
          <div className="wc-panel-head"><div><p className="wc-eyebrow">CLEARED RECORDINGS</p><h2>Worship library</h2></div><button className="wc-text-button" onClick={()=>setPage('library')}>See all →</button></div>
          {songs.length?libraryList(songs.slice(0,6),{report:true}):<p className="wc-empty">No recordings are available in the connected catalogue.</p>}
          {songs.some((song)=>song.isBundledRecording)&&<p className="wc-rights">The bundled hymn recording is CC0. Source and creator are credited beside the track.</p>}
          <h3 className="wc-hymn-heading">Hymn references (no recording supplied)</h3>
          <div className="wc-reference-grid">{staticCatalog.slice(0,6).map((song)=><article key={song.title}><strong>{song.title}</strong><span>{song.creator}</span><small>Reference only. LIFEOS does not provide an unlicensed recording.</small></article>)}</div>
        </section>
      </>}
      {page==='library'&&<section className="wc-panel">
        <div className="wc-panel-head"><div><p className="wc-eyebrow">AUTHORISED CATALOGUE</p><h2>Worship library</h2></div></div>
        {selectedCollection&&<p className="wc-selected-collection">Collection: {collections.find((item)=>item.id===selectedCollection)?.title||'Selected collection'} <button onClick={()=>setSelectedCollection('')}>Clear</button></p>}
        {artistFilter&&<p className="wc-selected-collection">Artist: {artistFilter} <button onClick={()=>setArtistFilter('')}>Clear</button></p>}
        <div className="wc-filter">
          <input type="search" value={query} onChange={(event)=>setQuery(event.target.value)} placeholder="Search title, artist, album…" aria-label="Search worship library"/>
          <select value={category} onChange={(event)=>{setCategory(event.target.value);setSelectedCollection('');}} aria-label="Filter by category">{CATEGORIES.map((item)=><option key={item}>{item}</option>)}</select>
          <select value={genreFilter} onChange={(event)=>setGenreFilter(event.target.value)} aria-label="Filter by genre"><option>All genres</option>{genres.map((item)=><option key={item.name}>{item.name}</option>)}</select>
          <select value={languageFilter} onChange={(event)=>setLanguageFilter(event.target.value)} aria-label="Filter by language"><option>All languages</option>{languages.map((item)=><option key={item}>{item}</option>)}</select>
        </div>
        {visibleSongs.length?libraryList(visibleSongs,{report:true}):<p className="wc-empty">No cleared recordings match these filters.</p>}
        <div className="wc-hymn-catalog"><h3>Hymn references</h3>{staticCatalog.map((song)=><div key={song.title}><span><strong>{song.title}</strong><small>{song.creator} · {song.type}</small></span><span className="wc-rights">Reference only · recording not supplied</span></div>)}</div>
      </section>}
      {page==='artists'&&<section className="wc-panel">
        <p className="wc-eyebrow">ARTISTS & WORSHIP LEADERS</p><h2>Discover artists</h2>
        <p className="wc-muted">Artist listings appear only when cleared recordings are published in the catalogue.</p>
        <div className="wc-artist-grid">{artists.map((artist)=><button className="wc-artist-card" key={artist.name} onClick={()=>{setArtistFilter(artist.name);setSelectedCollection('');setPage('library');}}>
          <span className="wc-artist-mark">♫</span><strong>{artist.name}</strong><small>{artist.songCount} cleared {artist.songCount===1?'recording':'recordings'}</small><small>{artist.albums.join(' · ')}</small>
        </button>)}</div>
        {!artists.length&&<p className="wc-empty">No artist recordings have been cleared for this catalogue yet.</p>}
      </section>}
      {page==='playlists'&&<section className="wc-panel">
        <p className="wc-eyebrow">YOUR LISTENING</p><h2>Playlists</h2>
        {!userId&&<p className="wc-empty">Sign in to create and sync private playlists.</p>}
        {userId&&<form className="wc-create-playlist" onSubmit={createPlaylist}><input value={playlistName} onChange={(event)=>setPlaylistName(event.target.value)} placeholder="Name a playlist" maxLength="100" required/><button className="wc-button">Create playlist</button></form>}
        {playlists.map((playlist)=><article className="wc-playlist" key={playlist.id}>
          <header><button className="wc-playlist-title" onClick={()=>setSelectedPlaylist(selectedPlaylist===playlist.id?'':playlist.id)}>{playlist.name} · {(playlistSongs[playlist.id]||[]).length} songs</button><button onClick={()=>renamePlaylist(playlist)}>Rename</button><button onClick={()=>deletePlaylist(playlist)}>Delete</button></header>
          {selectedPlaylist===playlist.id&&(playlistSongs[playlist.id]||[]).map((id)=>{const song=songs.find((item)=>item.id===id);return song?<div className="wc-playlist-item" key={id}><button onClick={()=>void play(song)}>{song.title} · {song.artist_name||song.category}</button><button onClick={()=>removeFromPlaylist(song.id,playlist.id)}>Remove</button></div>:null;})}
        </article>)}
        {userId&&!playlists.length&&<p className="wc-empty">Your playlists will appear here after you create one.</p>}
      </section>}
      {page==='favourites'&&<section className="wc-panel">
        <p className="wc-eyebrow">SAVED SONGS</p><h2>Favourite worship</h2>
        {libraryList(songs.filter((song)=>favourites.includes(song.id)),{report:true})}
        {!favourites.length&&<p className="wc-empty">{userId?'No favourite recordings are saved to this account yet.':'Sign in to save favourites to your account.'}</p>}
      </section>}
      {page==='history'&&<section className="wc-panel">
        <p className="wc-eyebrow">YOUR LISTENING</p><h2>Recently played</h2>
        {libraryList(history.map((entry)=>songs.find((song)=>song.id===entry.song_id)).filter(Boolean))}
        {!history.length&&<p className="wc-empty">{userId?'No account listening history is available yet.':'Sign in to sync your listening history.'}</p>}
      </section>}
      {page==='community'&&<section className="wc-panel wc-community">
        <p className="wc-eyebrow">PRAISE, WORSHIP & FELLOWSHIP</p><h2>Worship community</h2>
        <p>Share a music discussion or praise report. New public posts wait for moderator review.</p>
        {userId?<form className="wc-community-form" onSubmit={createWorshipPost}>
          <label>Post type<select value={communityDraft.post_type} onChange={(event)=>setCommunityDraft({...communityDraft,post_type:event.target.value})}><option value="worship">Worship discussion</option><option value="testimony">Praise report / testimony</option></select></label>
          <label>Your post<textarea value={communityDraft.body} onChange={(event)=>setCommunityDraft({...communityDraft,body:event.target.value})} rows="4" maxLength="5000" placeholder="Share a song, reflection, or praise report…" required/></label>
          <button className="wc-button">Submit for review</button>
        </form>:<p className="wc-empty">Sign in to share a song, discuss worship, or post a praise report.</p>}
        {ownPendingPosts.length>0&&<section className="wc-own-pending"><h3>Your posts awaiting review</h3>{ownPendingPosts.map((post)=><article key={post.id}><p>{post.body}</p><small>{post.post_type==='testimony'?'Praise report':'Worship discussion'} · {post.status}</small></article>)}</section>}
        <h3>Community posts</h3>
        {publicWorshipPosts.map((post)=><article className="wc-community-post" key={post.id}>
          <p className="wc-post-kind">{post.post_type==='testimony'?'PRAISE REPORT':'WORSHIP DISCUSSION'}</p><p>{post.body}</p>
          <div className="wc-community-reactions">{['amen','love','pray'].map((reaction)=>{const count=communityReactions.filter((item)=>item.post_id===post.id&&item.reaction===reaction).length;const selected=communityReactions.some((item)=>item.post_id===post.id&&item.user_id===userId&&item.reaction===reaction);return <button key={reaction} className={selected?'selected':''} onClick={()=>void toggleWorshipReaction(post,reaction)}>{reaction==='amen'?'🙏':reaction==='love'?'♡':'✧'} {count}</button>;})}</div>
          {(communityComments[post.id]||[]).map((comment)=><p className="wc-comment" key={comment.id}><strong>Community member</strong> {comment.body}</p>)}
          {userId&&<form className="wc-comment-form" onSubmit={(event)=>void addWorshipComment(event,post)}><input value={commentDrafts[post.id]||''} onChange={(event)=>setCommentDrafts({...commentDrafts,[post.id]:event.target.value})} maxLength="2000" placeholder="Write an encouraging comment…" aria-label={`Comment on ${post.post_type==='testimony'?'praise report':'worship discussion'}`} required/><button>Comment</button></form>}
        </article>)}
        {!publicWorshipPosts.length&&<p className="wc-empty">No approved worship discussions or praise reports yet.</p>}
        <section className="wc-recommendation">
          <h3>Recommend a song</h3>
          <form className="wc-community-form" onSubmit={submitRecommendation}><label>Song title<input value={recommendation.title} onChange={(event)=>setRecommendation({...recommendation,title:event.target.value})} required/></label><label>Artist<input value={recommendation.artist} onChange={(event)=>setRecommendation({...recommendation,artist:event.target.value})}/></label><label>Why do you recommend it?<textarea value={recommendation.note} onChange={(event)=>setRecommendation({...recommendation,note:event.target.value})} rows="3"/></label><button className="wc-button">Send for review</button></form>
          {submissions.filter((item)=>item.user_id===userId).map((item)=><p className="wc-submission" key={item.id}>{item.title} · {item.status}</p>)}
        </section>
      </section>}
      {page==='admin'&&moderator&&<section className="wc-panel">
        <p className="wc-eyebrow">MODERATOR TOOLS</p><h2>Manage worship catalogue</h2>
        <p className="wc-admin-note">Only upload or link audio you are authorised to stream. Uploaded files are publicly readable; do not upload premium or private recordings here.</p>
        <form className="wc-admin-form" onSubmit={addSong}>
          <h3>Add a cleared recording</h3>
          <label>Title<input value={songDraft.title} onChange={(event)=>setSongDraft({...songDraft,title:event.target.value})} required/></label>
          <label>Artist / worship leader<input value={songDraft.artist} onChange={(event)=>setSongDraft({...songDraft,artist:event.target.value})}/></label>
          <label>Album<input value={songDraft.album} onChange={(event)=>setSongDraft({...songDraft,album:event.target.value})}/></label>
          <label>Category<select value={songDraft.category} onChange={(event)=>setSongDraft({...songDraft,category:event.target.value})}>{CATEGORIES.slice(1).map((item)=><option key={item}>{item}</option>)}</select></label>
          <label>Genre<select value={songDraft.genre} onChange={(event)=>setSongDraft({...songDraft,genre:event.target.value})}>{genres.map((item)=><option key={item.name}>{item.name}</option>)}</select></label>
          <label>Language<input value={songDraft.language} onChange={(event)=>setSongDraft({...songDraft,language:event.target.value})} required maxLength="80"/></label>
          <label>Upload audio file<input type="file" accept="audio/mpeg,audio/ogg,audio/wav,audio/mp4,audio/webm" onChange={(event)=>setAudioFile(event.target.files?.[0]||null)}/></label>
          <label>Or authorised audio URL<input type="url" value={songDraft.audio_url} onChange={(event)=>setSongDraft({...songDraft,audio_url:event.target.value})} placeholder="https://…"/></label>
          <label>Artwork URL<input type="url" value={songDraft.artwork_url} onChange={(event)=>setSongDraft({...songDraft,artwork_url:event.target.value})}/></label>
          <label>Duration (seconds)<input type="number" min="0" value={songDraft.duration_seconds} onChange={(event)=>setSongDraft({...songDraft,duration_seconds:event.target.value})}/></label>
          <label>Rights basis<select value={songDraft.rights_basis} onChange={(event)=>setSongDraft({...songDraft,rights_basis:event.target.value})}>{RIGHTS_BASIS.map((basis)=><option key={basis} value={basis}>{basis.replace('_',' ').toUpperCase()}</option>)}</select></label>
          <label>Rights / source URL<input type="url" value={songDraft.rights_source_url} onChange={(event)=>setSongDraft({...songDraft,rights_source_url:event.target.value})} placeholder="License or permission reference"/></label>
          <label className="wide">Recording attribution<input value={songDraft.rights_attribution} onChange={(event)=>setSongDraft({...songDraft,rights_attribution:event.target.value})} maxLength="500" placeholder="Creator, label, and license details"/></label>
          <label className="wc-check"><input type="checkbox" checked={songDraft.offline_allowed} onChange={(event)=>setSongDraft({...songDraft,offline_allowed:event.target.checked})}/> Offline rights verified</label>
          <label className="wc-check wide"><input type="checkbox" checked={rightsConfirmed} onChange={(event)=>setRightsConfirmed(event.target.checked)} required/> I confirm LIFEOS has permission to publish and stream this recording.</label>
          <button className="wc-button">Publish cleared recording</button>
        </form>
        <form className="wc-admin-form" onSubmit={createCollection}>
          <h3>Create a collection</h3>
          <label>Collection title<input value={collectionDraft.title} onChange={(event)=>setCollectionDraft({...collectionDraft,title:event.target.value})} required/></label>
          <label>First song<select value={collectionDraft.song_id} onChange={(event)=>setCollectionDraft({...collectionDraft,song_id:event.target.value})}><option value="">No song yet</option>{songs.filter((song)=>song.isPersisted).map((song)=><option key={song.id} value={song.id}>{song.title}</option>)}</select></label>
          <label className="wide">Description<input value={collectionDraft.description} onChange={(event)=>setCollectionDraft({...collectionDraft,description:event.target.value})}/></label>
          <label className="wc-check"><input type="checkbox" checked={collectionDraft.premium} onChange={(event)=>setCollectionDraft({...collectionDraft,premium:event.target.checked})}/> Premium collection</label>
          <button className="wc-button">Create collection</button>
        </form>
        <h3>Catalogue</h3>{libraryList(songs,{report:true})}
        {submissions.filter((item)=>item.status==='pending').map((item)=><article className="wc-review-row" key={item.id}><span>{item.title} · {item.artist} · {item.note}</span><button onClick={async()=>{const {error:reviewError}=await supabase.from('worship_submissions').update({status:'approved'}).eq('id',item.id);if(reviewError)setError(reviewError.message);else await load();}}>Approve</button><button onClick={async()=>{const {error:reviewError}=await supabase.from('worship_submissions').update({status:'rejected'}).eq('id',item.id);if(reviewError)setError(reviewError.message);else await load();}}>Reject</button></article>)}
        {reports.map((report)=><article className="wc-review-row" key={report.id}><span>Report: {report.reason}</span><button onClick={async()=>{const {error:reportError}=await supabase.from('worship_reports').update({status:'resolved'}).eq('id',report.id);if(reportError)setError(reportError.message);else await load();}}>Resolve</button></article>)}
      </section>}
      <audio ref={audioRef} preload="metadata" playsInline onTimeUpdate={(event)=>setProgress(event.currentTarget.currentTime)} onLoadedMetadata={(event)=>setDurationSeconds(event.currentTarget.duration||0)} onCanPlay={()=>setPlayerStatus('ready')} onWaiting={()=>setPlayerStatus('loading')} onPlay={()=>{setPlaying(true);setPlayerStatus('ready');setPlayerError('');}} onPause={()=>setPlaying(false)} onError={()=>{if(audioRef.current?.src){setPlaying(false);setPlayerStatus('error');setPlayerError('The recording could not be loaded. Check the audio file, URL, and connection.');}}} onEnded={endPlayback}/>
      <footer className="wc-player" aria-label="Music player">
        <div className="wc-now-cover">{current?.artwork_url?<img src={current.artwork_url} alt=""/>:'♫'}</div>
        <div className="wc-now-title"><strong>{current?.title||'Choose a worship song'}</strong><span>{current?.artist_name||'Cleared recordings only'}</span></div>
        <div className="wc-controls">
          <div className="wc-transport">
            <button onClick={()=>move(-1)} aria-label="Previous song" disabled={!songs.length}>◀|</button>
            <button className="wc-play-toggle" onClick={()=>void togglePlayback()} aria-label={playing?'Pause':'Play'}>{playing?'Ⅱ':'▶'}</button>
            <button onClick={()=>move(1)} aria-label="Next song" disabled={!songs.length}>|▶</button>
            <button className={shuffle?'on':''} onClick={()=>setShuffle(!shuffle)} aria-label={`Shuffle ${shuffle?'on':'off'}`} aria-pressed={shuffle}>⤨</button>
            <button className={repeat?'on':''} onClick={()=>setRepeat(!repeat)} aria-label={`Repeat ${repeat?'on':'off'}`} aria-pressed={repeat}>↻</button>
          </div>
          <div className="wc-timeline"><span>{duration(progress)}</span><input type="range" min="0" max={durationSeconds||0} value={Math.min(progress,durationSeconds||0)} onChange={(event)=>{if(audioRef.current)audioRef.current.currentTime=Number(event.target.value);setProgress(Number(event.target.value));}} aria-label="Playback position" disabled={!durationSeconds}/><span>{duration(durationSeconds)}</span></div>
          <span className="wc-player-status" role={playerStatus==='error'?'alert':'status'}>{playerError|| (playerStatus==='loading'?'Loading audio…':playing?'Playing':current?'Ready':'Select a recording')}</span>
        </div>
        <label className="wc-volume">🔊<input type="range" min="0" max="1" step=".01" value={volume} onChange={(event)=>setVolume(Number(event.target.value))} aria-label="Volume"/></label>
      </footer>
    </main>
  );
}
