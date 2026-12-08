export const MAX_PREFERRED_NAME_LENGTH = 60;

export function getPreferredName(user) {
  const name = user?.user_metadata?.preferred_display_name;
  return typeof name === 'string' ? name.trim() : '';
}

export function homeGreeting(user) {
  const name = getPreferredName(user);
  return name ? `Welcome back, ${name}.` : 'Welcome to LIFEOS';
}

export async function savePreferredName(client, userId, value) {
  const name = value.trim();
  if (name.length > MAX_PREFERRED_NAME_LENGTH) {
    throw new Error(`Please use ${MAX_PREFERRED_NAME_LENGTH} characters or fewer.`);
  }
  if (!client || !userId) throw new Error('Please sign in to save your preferred name.');

  const { data, error } = await client.auth.updateUser({
    data: { preferred_display_name: name }
  });
  if (error) throw error;
  if (!data?.user || data.user.id !== userId || getPreferredName(data.user) !== name) {
    throw new Error('Your preferred name could not be confirmed. Please try again.');
  }
  return data.user;
}
