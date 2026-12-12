export interface ChatMessage {
  id: string;
  sender_id: string;
  body: string;
  created_at: string;
}

export interface ChatThreadSummary {
  application_id: string;
  job: { id: string; title: string };
  other: { id: string; first_name: string | null; photo_url: string | null };
  last_message: Omit<ChatMessage, 'id'> | null;
  writable: boolean;
}

export interface ChatMessages {
  other_id?: string;
  messages: ChatMessage[];
  writable: boolean;
}
