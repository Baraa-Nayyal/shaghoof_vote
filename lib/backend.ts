
import { supabase } from './supabase';

// Authentication

export async function login(email: string, password: string) {
  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password,
  });

  if (error) throw error;
  return data;
}

export async function logout() {
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

export async function getProfile() {
  const { data: { user }, error: authError } =
    await supabase.auth.getUser();

  if (authError) throw authError;
  if (!user) return null;

  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .single();

  if (error) throw error;
  return data;
}

// Posts

export async function getPosts() {
  const { data, error } = await supabase
    .from('posts')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) throw error;
  return data;
}

export interface PublishPostInput {
  title: string;
  description: string;
  categories: string[];
  url: string;
  avatarData?: string;
  imageData?: string;
  postText?: string;
}

export async function publishPost(post: PublishPostInput) {
  const { error } = await supabase.rpc('publish_post', {
    p: post,
  });

  if (error) throw error;
}

// Public voting - Name only

export async function castVote(
  postId: number,
  category: string,
  voterName: string
) {
  const { error } = await supabase.rpc('cast_vote', {
    p_post: postId,
    p_category: category,
    p_name: voterName,
  });

  if (error) throw error;
}

export async function getVoteCounts() {
  const { data, error } =
    await supabase.rpc('get_vote_counts');

  if (error) throw error;
  return data;
}

export async function getSettings() {
  const { data, error } = await supabase
    .from('settings')
    .select('*')
    .eq('id', 1)
    .single();

  if (error) throw error;
  return data;
}

// Super Admin

export async function getUsers() {
  const { data, error } = await supabase
    .from('profiles')
    .select('*');

  if (error) throw error;
  return data;
}

export async function updateUser(
  id: string,
  role: 'voter' | 'publisher',
  blocked: boolean
) {
  const { error } = await supabase.rpc('admin_member', {
    p_id: id,
    p_role: role,
    p_blocked: blocked,
  });

  if (error) throw error;
}

export async function setVoting(open: boolean) {
  const { error } = await supabase.rpc('admin_voting', {
    p_open: open,
  });

  if (error) throw error;
}

export async function deletePost(id: number) {
  const { error } = await supabase.rpc('admin_delete_post', {
    p_id: id,
  });

  if (error) throw error;
}

export async function getAllVotes() {
  const { data, error } = await supabase
    .from('votes')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) throw error;
  return data;
}

export async function getAuditLogs() {
  const { data, error } = await supabase
    .from('audit_logs')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) throw error;
  return data;
}
