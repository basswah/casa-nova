import { z } from 'zod';

// Avoid Zod's dynamic code probe under a strict Content Security Policy.
z.config({ jitless: true });
