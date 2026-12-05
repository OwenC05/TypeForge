# TypeForge

Open TypeForge and start typing. Your first block is 30 seconds of General practice. As you type on a physical QWERTY keyboard, Suggested looks for a letter pair that takes you longer than expected at your speed. When it finds one, the pair appears on the Suggested key. [Try TypeForge](https://typeforge-alpha.vercel.app)

- **Choose what to practise.** Stick with General, turn on capitals and punctuation, bring your own text, or choose one of 100 letter pairs. Pair drills start with a short word warm-up and underline the target in the sentences that follow.
- **See what happened.** General results lead with speed and accuracy. A drill leads with the pair or word you practised. Again starts the next block.
- **Follow a pair in Progress.** Compare Suggested’s starting estimate with later timings in ordinary typing. Keep an eye on speed and recurring mistakes alongside it.
- **Test whether practice helped.** If two of your slow pairs qualify, Progress offers a personal experiment. A coin assigns one pair to practice. Fresh checks measure both.

Results, pasted text and experiment data stay in this browser. You can export your results. The Lab explains how Suggested chooses a pair and how well the model predicted later timings. [Product guide](docs/product.md) · [Experiment guide](docs/pilot/experiment-v1.md)

## Run locally

With Node.js 24 or newer, run these commands and open the local address printed by Vite.

```sh
cd typing-app/client
npm ci
npm run dev
```

Run `npm run check` for the unit tests, TypeScript check and production build. Run `npm run preview` to serve that build. [Browser verification](docs/verification.md) · [Model reproduction](ml/README.md)
