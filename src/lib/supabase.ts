import { createClient } from '@supabase/supabase-js';

// Defaults preserve compatibility with the existing QuantQuest Supabase backend.
// Override via VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY in .env for self-hosting.
const SUPABASE_URL =
  import.meta.env.VITE_SUPABASE_URL || 'https://mpxayhidmnzykuibpfin.supabase.co';
const SUPABASE_ANON_KEY =
  import.meta.env.VITE_SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im1weGF5aGlkbW56eWt1aWJwZmluIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjY5MTg4NDIsImV4cCI6MjA4MjQ5NDg0Mn0.LbOySRbVBvH5UpHWMbO938p5tVUdGtAYnSMsW3Vi2e8';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
