# Twiggy Genie Official Dataset

Source: India AI Open, AI Engineer Build.

Download:
https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip

Extract the dataset into data/twiggy_genie_v1/.

## Dataset
- 120 restaurants across six Indian cities
- 3000 dishes
- 40 evaluation intents

## Setup
1. Configure .env.local using .env.example.
2. Run node --env-file=.env.local --import tsx scripts/migrate.ts
3. Run node --env-file=.env.local --import tsx scripts/seed.ts

Original restaurant and dish IDs are preserved.
Restaurant descriptions are treated as untrusted data.
The original dataset files are excluded from Git.
