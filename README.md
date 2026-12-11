# Command Board

One queue across every entity. Agents draft, rules and a reviewer check, the owner approves anything that leaves the building.

- App: Next.js on Vercel (project `command-board`, team `zion-crm`)
- Database: Supabase project `command-board` (ref `aijxpwhrjjxqboydbfdp`)
- Schema: `supabase/migrations/` (0001 schema and rules, 0002 reference data and tenant 1)
- Brief: https://claude.ai/artifact/8KzDpjpinKyjccLamhjXWn

## Run locally

    cp .env.example .env.local
    npm install
    npm run dev
