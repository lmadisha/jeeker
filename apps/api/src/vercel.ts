import { createApiHandler } from './server';

// Vercel Node function entry. Never read `request.body` here or in the handler:
// Vercel parses it lazily, and the payment webhook needs the raw stream.
export default createApiHandler();
