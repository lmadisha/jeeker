'use client';

import type { ClientOptions } from '@jeeker/api-client';

import RoleChoice from './RoleChoice';

// Sign-in is not chosen yet (#61), so there is no token. The route is wired and waits for it.
const client: ClientOptions = { baseUrl: process.env.NEXT_PUBLIC_API_URL ?? '', getToken: () => null };

export default function ChooseRole() {
  return <RoleChoice client={client} onDone={() => {}} />;
}
