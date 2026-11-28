export type Gender = 'Man' | 'Woman' | 'Non-binary';

export interface Profile {
  id: string;
  name: string;
  age: number;
  gender: Gender | null;
  bio: string | null;
  avatar_emoji: string | null;
  photo_url: string | null;
  interests: string[];
  created_at: string;
  updated_at: string;
  age_verified: boolean;
  verified: boolean;
  verified_at: string | null;
  distance_label?: string;
}

export interface Swipe {
  id: number;
  swiper_id: string;
  target_id: string;
  liked: boolean;
  created_at: string;
}

export interface Match {
  id: number;
  user_a: string;
  user_b: string;
  created_at: string;
}

export interface Message {
  id: number;
  match_id: number;
  sender_id: string;
  body: string;
  created_at: string;
}

export interface VerificationAttempt {
  id: number;
  user_id: string;
  provider: string;
  inquiry_id: string;
  passed: boolean;
  created_at: string;
}
