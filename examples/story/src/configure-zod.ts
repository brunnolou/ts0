import { z } from "zod"

// Configure Zod before app dependencies initialize schemas under strict CSP.
z.config({ jitless: true })
