export interface SavedFile {
  url: string;
  key: string;
}

export interface ReadResult {
  stream: NodeJS.ReadableStream;
  contentType?: string;
}

export interface StorageProvider {
  save(buffer: Buffer, filename: string, subdir: string): Promise<SavedFile>;
  // Used for protected retrieval (KYC docs) — streams the file through this service rather
  // than handing out a public/signed URL, so access stays gated by handleKycRetrieval's admin
  // JWT check regardless of which provider is backing storage. Returns null if the key doesn't exist.
  read(key: string): Promise<ReadResult | null>;
}
