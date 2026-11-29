import { env } from '../config/env.js';
import type { StorageProvider } from './storage.interface.js';
import { localStorageProvider } from './localStorage.provider.js';
import { cloudinaryStorageProvider } from './cloudinaryStorage.provider.js';

// cloudinaryStorage.provider.ts only validates/configures its CLOUDINARY_* env vars lazily, on
// first actual use (not here) — a local-only deploy shouldn't fail startup over unset
// Cloudinary vars. (This also avoids top-level await anywhere in the module graph: Hostinger's
// Node runtime loads the app via require(), which hard-fails — ERR_REQUIRE_ASYNC_MODULE — on an
// ESM graph containing one.)
export const storageProvider: StorageProvider =
  env.storageProvider === 'cloudinary' ? cloudinaryStorageProvider : localStorageProvider;
