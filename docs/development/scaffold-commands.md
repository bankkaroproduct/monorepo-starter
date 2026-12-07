# Scaffold commands

Every generator command run against this repo, in order.

```sh
pnpm dlx create-nx-workspace@24.1.1 monorepo-starter --preset=ts --pm=pnpm --formatter=prettier --linter=eslint --nxCloud=skip --analytics=false --aiAgents=claude --skipGitHubPush --interactive=false
pnpm add -Dw @nx/plugin@24.1.0 @nx/eslint@24.1.0 @nx/vitest@24.1.0
pnpm nx g @nx/plugin:plugin packages/blueprint --name=blueprint --linter=eslint --unitTestRunner=vitest --e2eTestRunner=none --tags=scope:tooling,type:plugin
```
