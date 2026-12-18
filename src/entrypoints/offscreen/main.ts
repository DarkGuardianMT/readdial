// The hidden page Chrome lets ReadDial keep open: it runs the local model
// while the side panel is closed (see src/lib/local/offscreen-host.ts).
import { hostOffscreen } from '@/lib/local/offscreen-host';

hostOffscreen();
