# When a stack needs repair

Before any repair, save where every branch is. It costs nothing, and makes each step below safe to undo:

```bash
git for-each-ref --format='%(refname:short) %(objectname)' refs/heads > <a file outside the repository>
```

To put one back: `git switch <branch>` and `git reset --hard <commit>`, once its work is committed.

## The remote has commits that this computer never had

`guard` names them. Someone else pushed, a workflow committed, or **Rebase stack** was used on the website.
`gh stack push` would discard them and report success.

1. Look: `git log <branch>..<remote>/<branch>`. Tell the owner whose they are, if they are not yours.
2. Keep them. If that list holds only their commits, put this computer's work on top, so that theirs keep
   their IDs and nobody has to repair a copy: `gh stack checkout <branch>`, then
   `git rebase <remote>/<branch>`. If it also lists old versions of your own commits, because a lower part
   moved, take over only theirs: `git cherry-pick <commit>` for each, lowest first. Their IDs change then, so
   tell the owner. Either way, finish with `gh stack rebase --upstack --no-trunk`.
3. Run `guard` again. It knows a change that you took over, also under another commit. If you had to resolve a
   conflict, it cannot know that and still names the commit: compare the two, and ask the owner before the push.

Discard such a commit only when the owner says so.

## A branch of that name exists only on the remote

`gh stack init` and `gh stack add` would start an empty one from the branch below, and a later push would
replace the work. Choose another name. If it is the work you want to go on with, get it first:
`git fetch <remote>`, then `git branch <name> <remote>/<name>`. `init` then takes it over.

## A part goes in the middle, moves, or is dropped

`gh stack add` works only at the top, and `gh stack modify` needs a person. So take the stack apart and
build it again. The branches and pull requests stay.

1. Note the commit of each branch.
2. `gh stack unstack`. If it is already published, this also removes the grouping on GitHub.
3. Put the commits in the new order, from the bottom up. For each part that gets another one below it:
   `git rebase --onto <new branch below> <old commit of the branch below> <branch>`.
4. `gh stack init --base <default branch> <branch> <branch>...`, lowest first, then `check`.
5. If it was published: `node "$S" guard submit && gh stack submit --auto`.

Merged parts stay in the old stack on GitHub. That is right.

## Finished work on one branch has to become a stack

1. Keep the finished work: `git branch <work>-finished`.
2. Start the stack as usual. In each part, take its files: `git checkout <work>-finished -- <file>...`. Use
   `git checkout -p` for a file with changes for two parts, and `git rm` for a deleted one.
3. At the top, `git diff --stat <work>-finished` must print nothing. Whatever it lists was lost.

## Sync says that it was aborted, or that a push failed

- **Sync aborted:** the stack here and the one on GitHub hold different parts. To take the one on GitHub, run
  `gh stack unstack --local`, then `gh stack checkout <pull request>`. To keep yours, take it apart
  and submit it again, as above.
- **Push failed:** the remote changed. Run `guard push`, and settle what it names.

## A merge failed, or stopped halfway

GitHub merges all of the parts or none, but there is a report of a merge that did not. Run `landed`. Where
it says that nothing arrived, correct the reason that `gh stack merge` gave, and ask again. Where some of it
arrived, stop: do not merge, close, or push anything before the owner has seen what is on the default branch.

## A part has no checks at all

GitHub starts no checks for a pull request that conflicts, and it can fail to start them. Run
`node "$S" guard sync && gh stack sync`. If they still do not start, close the pull request and open it again.

## Exit codes of gh stack

| Code | Meaning | Do |
|---|---|---|
| 2 | This branch is in no stack | `gh stack checkout <branch or pull request>` |
| 3 | Conflict | After `rebase`, resolve and `--continue`, or `--abort`. After `sync`, all is back as it was: run `gh stack rebase` |
| 4 | GitHub could not be reached, or the wrong account | `gh auth status` |
| 5 | Wrong arguments | `gh stack <command> --help` |
| 6 | The branch is in several stacks | Check out a branch that is in one only |
| 7 | A rebase is under way | `--continue` or `--abort` |
| 8 | Another `gh stack` is running | Wait and try again. Never delete its lock |
| 9 | No stacks for this repository | Check the account first: the wrong one gives this too |
| 10 | A restructuring was interrupted | `gh stack modify --abort` |

## Errors of the script

### usage

The command line is wrong. `--help` lists the commands.

### tool-unavailable

`git`, `gh`, or the extension is missing or failed. The message says which.

### input-unreadable

The folder is no repository, the branch is in no stack, or a name is wrong.

### internal

The script itself failed, with exit code 70, so it has checked nothing: do not go on to the step it guards.
Report the command and the message in this plugin's repository.
