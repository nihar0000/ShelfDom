# Continuing Shelfdom in Claude Code

This folder holds everything Claude Code needs to pick up where the claude.ai planning chat left off.

| File | What it is |
|---|---|
| `SPEC.md` | The full Phase 1 specification (awaiting your approval) |
| `CLAUDE.md` | Project instructions that Claude Code reads automatically at the start of every session: status, decisions and the spec-driven workflow rules |
| `START-HERE.md` | This guide |

Claude Code can't see the original chat, so these files are how the context travels.

## Option A: Claude Code in your terminal (recommended)

You need a Claude Pro, Max, Ultra, Team or Enterprise plan, or a Claude Console account.

1. **Install Claude Code**
   - macOS, Linux or WSL: `curl -fsSL https://claude.ai/install.sh | bash`
   - Windows PowerShell: `irm https://claude.ai/install.ps1 | iex`
   - Open a new terminal and run `claude --version`. You should see a version number followed by `(Claude Code)`.
2. **Unzip this folder** wherever you keep code, for example `~/code/shelfdom`.
3. **Start a session in the folder**
   ```bash
   cd ~/code/shelfdom
   git init
   claude
   ```
4. **Sign in** in the browser window that opens (first time only).
5. **Paste the kickoff prompt** below.

Tip: run `/context all` inside Claude Code and look under **Memory files** to confirm `CLAUDE.md` was loaded.

## Option B: move the original chat into a Claude Code project (if your account has it)

In the claude.ai chat, open the chat's menu and look for **Move to project**. If it's there, the conversation (messages and files) moves into a project at claude.ai/code and continues as a thread.

- Projects are in public beta, and **Move to project** is rolling out gradually on Pro and Max plans. If you don't see it, use Option A.
- Projects that work on code need the code on github.com with the Claude GitHub App installed on the repository. Put these three files in that repository first.
- Moving archives the original chat. Archived chats can be deleted but not unarchived.

## Kickoff prompt (paste into Claude Code)

```text
I'm continuing the Shelfdom project from a planning conversation in claude.ai.
Read CLAUDE.md, then SPEC.md's table of contents, §0, §1 and §11.
Phase 1 is done and SPEC.md is waiting for my review. Don't write any code yet.
Give me a short summary of the open questions Q-01 to Q-07 with your
recommendation for each, then wait for my answers and my "Approved".
```

## When you're ready to approve

```text
Approved. My answers: Q-01 ..., Q-02 ..., Q-03 ..., Q-04 ..., Q-05 ..., Q-06 ..., Q-07 ...
Record these in SPEC.md (§0.2, §11 and the §13.8 changelog), then start M1.
```

## Docs

- Claude Code quickstart: https://code.claude.com/docs/en/quickstart
- How CLAUDE.md works: https://code.claude.com/docs/en/memory
- Projects (Move to project): https://code.claude.com/docs/en/claude-projects
