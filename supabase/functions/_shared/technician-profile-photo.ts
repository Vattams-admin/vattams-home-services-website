// The historical profile_photo_url field can contain a same-project public
// Storage URL. New records store only the validated object path.
export const PROFILE_PHOTO_BUCKET = "technician-photos";
export const PROFILE_PHOTO_TTL_SECONDS = 300;
const PUBLIC_PREFIX = "/storage/v1/object/public/" + PROFILE_PHOTO_BUCKET + "/";
const PHOTO_PATH = /^(?:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}|[0-9]{10})\/(?:profile_photo|profile_photo\.(?:jpe?g|png|webp))$/i;

export function resolveProfilePhotoPath(value: unknown, supabaseUrl: string): string | null {
  if (typeof value !== "string" || value.length > 512) return null;
  if (PHOTO_PATH.test(value)) return value;
  try {
    const url = new URL(value);
    if (url.origin !== new URL(supabaseUrl).origin || url.username || url.password ||
        url.search || url.hash || !url.pathname.startsWith(PUBLIC_PREFIX)) return null;
    const path = url.pathname.slice(PUBLIC_PREFIX.length);
    return PHOTO_PATH.test(path) ? path : null;
  } catch {
    return null;
  }
}

type PhotoStorage = {
  from(bucket: string): {
    createSignedUrl(path: string, ttl: number): Promise<{
      data: { signedUrl: string } | null;
      error: unknown;
    }>;
  };
};

export async function signProfilePhoto(storage: PhotoStorage, stored: unknown, supabaseUrl: string): Promise<string | null> {
  const path = resolveProfilePhotoPath(stored, supabaseUrl);
  if (!path) return null;
  try {
    const { data, error } = await storage.from(PROFILE_PHOTO_BUCKET).createSignedUrl(path, PROFILE_PHOTO_TTL_SECONDS);
    return error ? null : data?.signedUrl ?? null;
  } catch {
    return null;
  }
}
