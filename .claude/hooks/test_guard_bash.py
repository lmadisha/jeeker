"""Check the Bash guard using the hook's JSON input protocol."""
from concurrent.futures import ThreadPoolExecutor
import json
import os
from pathlib import Path
import shlex
import subprocess
import sys
from tempfile import TemporaryDirectory

hooks = Path(__file__).resolve().parent
cases = [
    ("chmod +x .githooks/pre-push && git push -u origin feat/1-x", 0),
    ("rm -f foo; git push -u origin fix/2-x", 0),
    ("git push -u origin feat/12-main-screen", 0),
    ("gh issue comment 2 --body-file plan.md", 0),
    ("git commit -m 'Document git push --force origin x'", 0),
    ("git commit --message '- no more --no-verify'", 0),
    ("git commit --message x -n", 2),
    ('git commit -m "git push --force is banned"', 0),
    ("cat <<EOF >plan.md\ngit push -f origin x\nEOF\ngh issue comment 2 --body-file plan.md", 0),
    ("cat <<-'PLAN-END'\n\tgit push -f origin x\n\tPLAN-END\ngit push -u origin fix/2-x", 0),
    ("echo git push -f", 2),
    ("git push --follow-tags origin x", 0),
    ("git push --force origin feat/1-x", 2),
    ("git push origin feat/1-#x --force", 2),
    ("git push -f origin feat/1-x", 2),
    ("git push --force-with-lease origin x", 2),
    ("git push origin +feat/1-x", 2),
    ("git push origin main", 2),
    ("git push origin develop", 2),
    ("git push origin master", 2),
    ("git push origin HEAD:main", 2),
    ("git push", 0),
    ("cd repo && git push -f origin x", 2),
    ("(git push -f origin x)", 2),
    ("(git push origin main)", 2),
    ("env A=1 git push -f origin x", 2),
    ("A=1 git push -f origin x", 2),
    ("git -C repo push -f origin x", 2),
    ("git -c core.x=y push origin main", 2),
    ("git push -fu origin x", 2),
    ("git push -uf origin x", 2),
    ("cd repo; git push", 0),
    ("false || git push origin develop", 2),
    ("true | git push origin main", 2),
    ("cd repo\n  git push origin main", 2),
    ("command git push -f origin x", 2),
    ("if true; then git push -f origin x; fi", 2),
    ("for ref in x; do git push -f origin x; done", 2),
    ("exec git push -f origin x", 2),
    ("sudo git push -f origin x", 2),
    ("nohup git push -f origin x", 2),
    ("time git push -f origin x", 2),
    ("! git push -f origin x", 2),
    ("builtin git push -f origin x", 2),
    ("xargs git push -f origin x", 2),
    ("command git push origin main", 2),
    ('bash -c "git push -f origin x"', 2),
    ('sh -c "git push origin HEAD:develop"', 2),
    ('zsh -c "git push -u"', 0),
    ("true & /usr/bin/git --no-pager -p push -u", 0),
    ('git push -f origin x "', 2),
    ("git commit --no-verify -m x", 2),
    ("git push -u origin main", 2),
    ("git push origin feat/1-x:refs/heads/main", 2),
    ("git push origin :main", 2),
    ("git push origin heads/main", 2),
    ("git push origin --delete develop", 2),
    ("git push origin staging", 2),
    ("git -C /repo push origin main", 2),
    ("git push --all origin", 2),
    ("git push --branches origin", 2),
    ("git push --mirror origin", 2),
    ("git push --no-verify origin feat/1-x", 2),
    ('OUT="$(git push origin main 2>&1)"', 2),
    ('OUT="`git push origin main`"', 2),
    ('OUT="$(true "$(git push origin main)")"', 2),
    ('bash -lc "git push -f origin x"', 2),
    ('bash -o pipefail -lc "git push -f origin x"', 2),
    ("eval 'git push origin main'", 2),
    ("git commit -nm x", 2),
    ("git commit -anm x", 2),
    ("git commit --no-verif -m x", 2),
    ("git notes add --no-veri", 2),
    ("git -c core.hooksPath=/dev/null commit -m x", 2),
    ("git config --unset core.hooksPath", 2),
    ("git config --global CORE.HOOKSPATH somewhere", 2),
    ("git config unset core.hooksPath", 2),
    ("git -C /repo reset --hard", 2),
    ("git reset HEAD~1 --hard", 2),
    ("dbmate --url x drop", 2),
    ("docker exec db dropdb x", 2),
    ('psql -c "DROP  DATABASE x"', 2),
    ('echo "drop database x" | psql', 2),
    ("psql <<SQL\ndrop database x\nSQL", 2),
    ("psql <<SQL\nDrOp\n  ScHeMa\tpublic;\nSQL", 2),
    ("psql postgres://u@db.x.supabase.co/postgres", 2),
    ("psql postgres://u@ep-x.neon.tech/db", 2),
    ("DATABASE_URL=postgres://u@34.1.2.3/db dbmate up", 2),
    ("PGHOSTADDR=10.0.0.5 dbmate up", 2),
    ("A=postgres://u@10.0.0.9; psql $A/db", 2),
    ('psql "$JEEKER_TEST_REMOTE_DB"', 2),
    ("psql -h 34.1.2.3 -U u db", 2),
    ("docker exec jeeker-db psql -h34.1.2.3", 2),
    ("PGHOST=db.example.com pg_dumpall", 2),
    ("pg_restore --host=db.example.com", 2),
    ("createdb --host db.example.com", 2),
    ('psql "host=db.example.com dbname=x"', 2),
    ("psql 'hostaddr=34.1.2.3 dbname=x'", 2),
    ('psql "$URL?sslmode=require"', 2),
    ("psql 'sslmode=verify-full'", 2),
    ("psql 'postgresql:///db?host=db.example.com'", 2),
    ('rm -r /', 2),
    ('rm -R /*', 2),
    ('rm -rf ~', 2),
    ('rm -fr ~/', 2),
    ('rm --recursive ~/*', 2),
    ('rm -rf $HOME', 2),
    ('rm -rf "$HOME"/', 2),
    (f"rm -rf {Path.home()}", 2),
    ('rm -rf ..', 2),
    ('rm -rf .', 2),
    ('git push -q 2>&1 | tail -1; gh api repos/o/r/pulls/1/comments/2/replies -f body="Fixed"', 0),
    ("git push origin --delete fix/220-x", 0),
    ("git push -n origin feat/1-x", 0),
    ("git commit -uno -m x", 0),
    ("git commit -mn", 0),
    ('git commit -m "-n"', 0),
    ('git commit -m "--no-verif"', 0),
    ('git commit -m ">" -n', 2),
    ('git commit -am "-n"', 0),
    ('git commit -m "docs: explain why --no-verify is banned"', 0),
    ("git -c core.hooksPath=.githooks commit -m x", 0),
    ("git config core.hooksPath", 0),
    ("git config core.hooksPath 2>/dev/null", 0),
    ("git push origin main >/tmp/out 2>&1", 2),
    ('bash -euo pipefail -c "git push origin main"', 2),
    ("x=$((1<<2))\ngit push origin main", 2),
    ("git log -S '--no-verify'", 0),
    ("git grep -e '--no-verify'", 0),
    ("git show '--no-verify'", 0),
    ("git diff -S '--no-verify'", 0),
    ("S=/tmp/x; cat > $S/notes.md <<'EOF'\ndrop database x\nEOF", 0),
    ("rm -rf *", 2),
    ("cd / && rm -rf *", 2),
    ("cd ~ && rm -rf *", 2),
    ("git config --get core.hooksPath", 0),
    ("git config core.hooksPath .githooks", 0),
    ("gh pr create --body 'Never run `git push --force`'", 0),
    ("grep -rn 'git reset --hard' docs", 0),
    ("cat <<EOF >plan.md\ndrop database; sslmode=require; cloudsql\nEOF", 0),
    ("""git commit -m "$(cat <<'EOF'
Never git push --force or drop database.
EOF
)" """, 0),
    ("psql postgres://postgres:postgres@127.0.0.1:5432/db -c 'select 1'", 0),
    ("psql postgresql://u@[::1]/db", 0),
    ("psql postgresql://u@%2Ftmp/db", 0),
    ("psql -h /var/run/postgresql", 0),
    ("pg_isready -h 127.0.0.1", 0),
    ('psql "$DATABASE_URL" -c \'select 1\'', 0),
    ("psql postgres://u@${JEEKER_UNSET_HOST}/db", 0),
    ('gh secret set X --body "postgres://u@db.x.supabase.co/db"', 0),
    ("docker exec jeeker-db psql -U postgres -c 'select 1'", 0),
    ('eval "$(ssh-agent -s)"', 0),
    ('bash -c "cd $(pwd) && ls"', 0),
    ('eval "$(git push origin main)"', 2),
    ('bash -c "echo $(git push origin main)"', 2),
    ("cat >pr.md <<EOF\nNever run `git push -f origin x`\nEOF", 2),
    ("cat >pr.md <<EOF\nNever run \\`git push -f origin x\\`\nEOF", 0),
    ("cat >pr.md <<EOF\n$(cat body.md) it's 5\" (wide\nEOF", 0),
    ("true " + '"$(' * 40, 0),
    ("{ rm -rf ~; }", 2),
    ("f() { sh <<'EOF'\ngit push origin main\nEOF\n}; f", 2),
    ('echo "$(case x in x) git push origin main ;; esac)"', 2),
    ('echo "$(case x in (x) true ;; *) true ;; esac) git push origin main"', 0),
    ("rm -rf node_modules", 0),
    ("rm -rf ../jeeker-check", 0),
    ("cd /tmp/x && rm -rf ./*", 0),
    ("git rm -r .", 0),
    ("env -i rm -rf ~", 2),
    ("sudo -u root rm -rf ~", 2),
    ("nice -n 5 rm -rf ~", 2),
    ("xargs -0 rm -rf ~", 2),
    ("echo rm -rf ~", 0),
    ("echo bash -c 'git push origin main'", 0),
    ("sudo -u root bash -c 'git push origin main'", 2),
    ("bash <<< 'git push -f origin x'", 2),
    ("cat <<'EOF' | bash\ngit push -f origin x\nEOF", 2),
    ("cat <<'EOF' | tee x | sudo bash -s\ngit push -f origin x\nEOF", 2),
    ("echo 'git push -f origin x' | bash", 2),
    ("echo 'git push -f origin x' |\n  bash", 2),
    ("printf 'git push origin main\\n' | sh", 2),
    ("echo 'true\\ngit push origin main' | sh", 2),
    ("{ echo 'git push origin main'; } | bash", 2),
    ("bash -c \"$(cat <<'EOF'\ngit push origin main\nEOF\n)\"", 2),
    ("bash -c \"$(cat <<'EOF'\nls -la\nEOF\n)\"", 0),
    ("eval \"$(echo git push origin main)\"", 2),
    ("echo \"$(cat <<'EOF'\ngit push origin main\nEOF\n)\" | bash", 2),
    ("echo \"$(cat <<'EOF'\ngit push origin main\nEOF\n)\"", 0),
    ("cat > notes.md <<'EOF'\ngit push origin main\nEOF\necho ls | bash", 0),
    ("echo 'git push -f origin x' |& bash", 2),
    ("echo 'git push -f origin x' || bash", 0),
    ("cat <<'EOF' | bash -c 'cat > notes.md'\ngit push -f origin x\nEOF", 0),
    ("bash build.sh <<'EOF'\ngit push -f origin x\nEOF", 0),
    ("echo 'git push -f origin x' > notes.md; bash build.sh", 0),
    ("cat <<'EOF' | tee notes.md\ngit push -f origin x\nEOF", 0),
    ("trap 'git push origin main' EXIT", 2),
    ("echo 'drop database is banned'; date", 0),
    ("pnpm test && git commit -m 'docs: explain drop database'", 0),
    ("SQL='drop database x'; node query.js \"$SQL\"", 2),
    ("node query.js \"$(echo drop database x)\"", 2),
    ("echo 'drop database x' | node query.js", 2),
    ("cat > /tmp/x.sh <<'EOF'\npsql -c 'drop database x'\nEOF\ncd /tmp && bash x.sh", 2),
    ("(echo 'begin;'; echo 'drop database x') | psql", 2),
    ("psql -c 'select 1'; echo 'drop database is banned'", 0),
    ("cat > database/migrations/1_x.sql <<'EOF'\ndrop database x;\nEOF\ndbmate up", 2),
    ("echo 'drop database x' > q.sql; psql < q.sql", 2),
    ("echo 'drop database x' > q.sql; node query.js < q.sql", 2),
    ("pnpm test > out.txt; cat out.txt; date; echo 'drop database is banned'", 0),
    ('trap \'rm -rf "$tmp"\' EXIT', 0),
    ('psql "host = db.example.com dbname = x"', 2),
    ("psql 'dbname=x hostaddr = 34.1.2.3'", 2),
    ("psql 'dbname=x sslmode = require'", 2),
    ("psql \"dbname=x sslmode = 'require'\"", 2),
    ('DATABASE_URL="$OTHER_URL?sslmode=require" dbmate up', 2),
    ('DATABASE_URL="$OTHER_URL?sslmode=disable" dbmate up', 0),
    ('psql "host = localhost dbname = x"', 0),
    ('psql --dbname="host=db.example.com"', 2),
    ('psql "$DATABASE_URL" -c "update x set host=\'a.example.com\'"', 0),
    ("export PGHOST=db.example.com && psql -U x", 2),
    ("export PGHOSTADDR=34.1.2.3 && psql -U x", 2),
    ("export PGHOST=localhost PGHOSTADDR=127.0.0.1 && psql -U x", 0),
    ("bash -c $'rm -rf ~'", 2),
    ("bash -c $'git push --force origin x'", 2),
    ("eval $'git push origin main'", 2),
    (r"bash -c $'true\ngit push origin main'", 2),
    (r"bash -c $'g\x69t push origin main'", 2),
    (r"bash -c $'g\151t push origin main'", 2),
    (r"bash -c $'g\u0069t push origin main'", 2),
    ("echo $'git push origin main' | sh", 2),
    ("git push origin $'main'", 2),
    (r"echo $'it\'s' && git push origin main", 2),
    ('bash -c $"git push origin main"', 2),
    (r"git commit -m $'don\'t run; git push origin main'", 0),
    ("echo $'git push origin main'", 0),
    (r"IFS=$'\n' read -r x", 0),
    (r"grep $'\t' notes.md", 0),
    ('echo "costs $\'5\'"', 0),
    (r"echo $'\xq \uabc \z'", 0),
    ("bash -c $'git push origin main", 2),
    ("cat <<'EOF' | psql\n\\connect postgresql://u@db.example.com/postgres\nEOF", 2),
    (r"echo '\c postgres://u@db.example.com/x' | psql", 2),
    (r"psql <<< '\c postgres://u@db.example.com/x'", 2),
    (r"""psql -c '\c "host=db.example.com"'""", 2),
    (r"psql --command='\c postgres u db.example.com 5432'", 2),
    (r"psql -c'\c postgres u db.example.com 5432'", 2),
    ("echo 'git push origin main' > notes.md; { echo ls; } | bash", 0),
    ("(echo 'git push origin main') | bash", 2),
    ("for i in 1; do echo 'git push origin main'; done | sh", 2),
    ("echo 'git push origin main' | { cd apps; bash; }", 2),
    ("cd /tmp | cat; rm -rf .", 2),
    ("cd /tmp & wait; rm -rf .", 2),
    ("cd /tmp && ls & rm -rf .", 2),
    ("true | cd /tmp; rm -rf .", 2),
    ("{ cd /tmp; ls; } | cat; rm -rf .", 2),
    ("if cd /tmp; then ls; fi | cat; rm -rf .", 2),
    ("for i in 1; do cd /tmp; done | cat; rm -rf .", 2),
    ("while false; do cd /tmp; done | cat; rm -rf .", 2),
    ("{ cd /tmp; } & wait; rm -rf .", 2),
    ("f() { cd /tmp; }; rm -rf .", 2),
    ("case x in x) cd /tmp;; esac | cat; rm -rf .", 2),
    ("(case x in x) cd /tmp;; esac; ls); rm -rf .", 2),
    ("cd /usr && ls | cat; rm -rf .", 0),
    ("{ cd /usr; ls; }; rm -rf .", 0),
    ("cd /usr &&\nls | tail -1\nrm -rf .", 0),
    ("if cd /usr; then rm -rf .; fi", 0),
    ("case x in x) cd /usr;; esac; rm -rf .", 0),
    ("dash -c 'git push origin main'", 2),
    ("ksh -c 'git push origin main'", 2),
    ("bash /dev/stdin <<'EOF'\ngit push origin main\nEOF", 2),
    ("source /dev/stdin <<'EOF'\ngit push origin main\nEOF", 2),
    (". /dev/stdin <<< 'git push origin main'", 2),
    ("bash <(echo 'git push origin main')", 2),
    ("source <(echo 'git push origin main')", 2),
    (". <(echo 'git push origin main')", 2),
    ("(bash) <<'EOF'\ngit push origin main\nEOF", 2),
    ("{ cd apps; bash; } <<'EOF'\ngit push origin main\nEOF", 2),
    ("while read -r line; do echo $line; done <<'EOF'\ngit push origin main\nEOF", 0),
    ("source ~/.zshrc && . ./env.sh && pnpm test", 0),
    ("echo 'git push origin main' | tee .", 0),
    ("cat <<\\EOF > notes.md\ngit push origin main\nEOF", 0),
    ("bash <<\\EOF\ngit push origin main\nEOF", 2),
    ("ssh host 'git push --force origin x'", 2),
    ("ssh host 'cd /srv && git reset --hard'", 2),
    ("env -S 'git push origin main'", 2),
    ("X='rm -rf ~'; $X", 2),
    ("alias x='git reset --hard'; x", 2),
    ("node notes.mjs 'Never run git push --force'", 0),
    ("D='dbmate --migrations-dir database/migrations'; $D up", 0),
    ("psql -qAth db.example.rds.amazonaws.com -U x", 2),
    ('psql -d"host=db.example.rds.amazonaws.com dbname=x"', 2),
    ("psql -h /cloudsql/project:region:name -U x", 2),
    ("PGSSLMODE=require psql x", 2),
    ("psql -qAth localhost -U x", 0),
    ("pg_dump x > x.sql && curl https://storage.googleapis.com/x", 0),
    ("psql -h localhost -c \"select 'postgres://u@db.example.com/x'\"", 0),
    ("psql -dpostgres://u@db.example.com/x", 2),
    ('psql -Atd"host=db.example.com dbname=x"', 2),
    ('psql -d"hostaddr=10.0.0.5 dbname=x"', 2),
    ('psql -Atd"host=localhost dbname=x"', 0),
    ("psql -dhealth -c 'select 1'", 0),
    ("pg_dump -nauth jeeker", 0),
    ("psql -Ath db.example.com x", 2),
    ("psql -Athdb.example.com x", 2),
    ("psql -Athlocalhost x", 0),
    ("pg_dump -sOh db.example.com x", 2),
    ("pg_dump -thealth x", 0),
    ("psql -Atc'\\connect x u db.example.com'", 2),
    ("node seed.mjs postgres://u@db.example.com/x", 2),
    ("node seed.mjs --url=postgres://u@db.example.com/x", 2),
    ("python3 -c \"urlparse('postgres://u@db.example.com/x')\"", 0),
    ("curl -d '{\"url\": \"postgres://u@db.example.com/x\"}' localhost:3000", 0),
    ("for i in 1; do f() { cd /usr; }; rm -rf .; done", 2),
    ("function f { cd /usr; }; rm -rf .", 2),
    ("function f {\ncd /usr\n}\nrm -rf .", 2),
    ("function f() { cd /usr; }; rm -rf .", 2),
    ("eval 'cd /usr'; rm -rf .", 0),
    ("cd /usr; eval 'rm -rf .; cd ~'", 0),
    ("trap 'cd /usr' EXIT; rm -rf .", 2),
    ("rm -rf ./{*,.*}", 2),
    ("rm -rf {dist,{apps,.}}", 2),
    ("rm -rf {dist,apps/{dist,.next}}", 0),
    ("rm -rf **/*", 2),
    ("rm -rf apps/**/*", 0),
    ("cd apps && rm -rf \"$PWD\"", 0),
    ("rm -rf ${PWD}/*", 2),
    ("rm -rf ~+", 2),
    ("rm -rf \"$(pwd)\"", 2),
    ("cd apps && rm -rf \"$(pwd)\"", 0),
    ("cd apps; trap -- 'rm -rf .' EXIT; cd ..; exit; cd /usr", 2),
    ("cd apps; trap 'rm -rf .' EXIT; bash -c 'cd ..'; (cd ..)", 0),
    ("(trap 'rm -rf .' EXIT; cd /usr)", 2),
    ("trap 'git commit -m x' EXIT; git switch develop", 2),
    ("trap 'git switch develop' EXIT; git commit -m x", 0),
    ("cd missing; rm -rf *", 2),
    ("cd missing && ls\nrm -rf *", 2),
    ("cd missing; rm -rf *; cd ..; ls missing", 2),
    ("cd missing && cd /usr; rm -rf *", 2),
    ("cd apps; source /dev/stdin <<< 'cd ..'; rm -rf .", 2),
    ("cd apps; . <(echo 'cd ..'); rm -rf .", 2),
    ("cd apps; bash /dev/stdin <<< 'cd ..'; rm -rf .", 0),
    ("pushd apps; rm -rf .", 0),
    ("pushd apps && popd; rm -rf .", 2),
    ("bash -c 'pushd apps; rm -rf .'", 0),
    ("tmux new -d 'pushd apps; rm -rf .'", 0),
    ("pushd apps; pushd; rm -rf .", 2),
    ("cd apps; pushd; rm -rf .", 2),
    ("pushd missing; rm -rf .", 2),
    ("pushd -n /usr; rm -rf .", 2),
    ("cd /usr; cd -; rm -rf .", 2),
    ("cd apps; cd /usr; cd -; rm -rf .", 0),
    ("cd /usr; cd missing; cd -; rm -rf .", 2),
    ("(pushd /usr); popd; rm -rf .", 2),
    ("pushd /usr; (popd); rm -rf .", 0),
    ("popd && cd /usr; rm -rf .", 2),
    ("popd || cd apps; rm -rf .", 0),
    ("pushd /usr; pushd /tmp; pushd +2; rm -rf .", 2),
    ("pushd /usr; pushd /tmp; pushd -0; rm -rf .", 2),
    ("pushd /usr; pushd /tmp; popd +1; popd; rm -rf .", 2),
    ("pushd /usr; popd +1; rm -rf .", 0),
    ("pushd /usr; popd +2 && cd apps; popd; rm -rf .", 2),
    ("pushd /usr; cd +1; rm -rf .", 2),
    ("{ cd missing; } && cd /usr; rm -rf .", 2),
    ("bash -c 'cd missing' && cd /usr; rm -rf .", 2),
    ("X=$(cd missing) && cd /usr; rm -rf .", 2),
    ("! cd missing && rm -rf .", 2),
    ("cd . || cd /usr; rm -rf .", 2),
    ("cd apps || cd ..; rm -rf .", 0),
    ("cd missing || cd apps; rm -rf .", 0),
    ("ls dist; cd dist; rm -rf *", 2),
    ("find dist -type f | (wc -l); chmod -R u+w dist; cd dist; rm -rf *", 2),
    ("ls dist; cd dist && rm -rf *", 0),
    ("bash -c 'echo Cleaning dist; cd dist; rm -rf *'", 2),
    ("ls dist || mkdir -p dist/a; cd dist/a; rm -rf *", 0),
    ("bash -c 'mkdir dist'; cd dist; rm -rf *", 0),
    ("mkdir dist-2; cd dist; rm -rf *", 2),
    ("echo dist | xargs mkdir; cd dist; rm -rf *", 0),
    ("while read d; do mkdir $d; done <<< dist; cd dist; rm -rf *", 0),
    ("cd missing && true || cd apps; rm -rf .", 0),
    ("cd - || cd /usr; rm -rf .", 2),
    ("cd - && cd /usr; rm -rf .", 2),
    ("ssh host 'set -e; git push --force origin feat/1-x'", 2),
    ("ssh -tp 22 host 'if true; then timeout 9 git push --force origin feat/1-x; fi'", 2),
    ("ssh host -t git push --force origin feat/1-x", 2),
    ("ssh -p 22 host \"echo 'git push --force origin feat/1-x'\"", 0),
    ("GIT_SSH=/usr/bin/ssh git push origin main", 2),
    ("which ssh git psql", 0),
    ("ssh host 'psql -h localhost -c \"select 1\"'", 2),
    ("ssh host <<'EOF'\ncd app && dbmate up\nEOF", 2),
    ("ssh host \"sudo bash -c 'pg_dump jeeker'\"", 2),
    ("ssh host \"echo 'psql is there'\" && psql -h localhost -c 'select 1'", 0),
    ("bash -c 'echo \"done; git push --force is banned\"'", 0),
    ("su me -c 'set -e; FOO=1 git push --force origin feat/1-x'", 2),
    ("ssh host \"bash -c 'git push --force origin feat/1-x'\"", 2),
    ("ssh host <<'EOF'\nset -e\ngit push --force origin feat/1-x\nEOF", 2),
    ("ssh host 'cd app && git pull && pnpm build'", 0),
    ("ssh host 'cat > notes.txt' <<'EOF'\nit's done\nEOF", 0),
    ("codex exec 'Do not use git push --force; use git push'", 0),
    ("codex exec \"Read this first:\ngit status\nThen don't push\"", 0),
    ("git push origin :", 2),
    ("git push origin 'refs/heads/*'", 2),
    ("git push origin 'refs/*:refs/*'", 2),
    ("git push origin 'refs/heads/feat/*'", 0),
    ("git push -o main origin feat/1-x", 0),
    ("cd missing && eval 'cd /usr'; rm -rf *", 2),
    ("cd missing && rm -rf *", 0),
    ("cd apps && mkdir -p fresh && cd fresh; rm -rf *", 0),
    ('cd "$JEEKER_UNSET_FOLDER" && rm -rf *', 2),
    ("cd /usr; cd -; rm -rf .", 2),
    ('cd "$JEEKER_UNSET_FOLDER" && rm -rf dist', 0),
    ('cd "$(git rev-parse --show-toplevel)" && rm -rf *', 2),
    ('eval "$(' * 25 + "ls" + ')"' * 25, 2),  # Too slow to read, so the time limit blocks it.
]
for body, expected in (
    (r"\connect postgresql://u@db.example.com/postgres", 2),
    (r'\c "host=db.example.com dbname=x"', 2),
    (r"\c postgres u db.example.com 5432", 2),
    (r"\connect jeeker_test", 0),
    (r"\c postgres://u@localhost/x", 0),
    (r"\c - - localhost 5433", 0),
    ("update x set host='a.example.com'", 0),
):
    cases.append((f'psql "$DATABASE_URL" <<\'EOF\'\n{body}\nEOF', expected))
for body in ("It's", 'One "', "unbalanced (", "`git push --force`",
             'It\'s "blocked": `git push --force`, (drop database x) and rm -rf ~'):
    message = f'gh pr edit 5 --body "$(cat <<\'EOF\'\n{body}\nEOF\n)"'
    cases.extend([(message, 0), (f"{message} && git push origin main", 2)])

for shell in ("bash", "sh", "zsh"):
    for flags in ("", " -s"):
        cases.append((f"{shell}{flags} <<'EOF'\ngit push -f origin x\nEOF", 2))


def run_hook(name, payload, env=None, cwd=None):
    return subprocess.run(
        [str(hooks / name)], input=payload, capture_output=True, text=True,
        env=env if env is not None else hook_env, cwd=cwd,
    )


def check(command, expected, cwd):
    result = run_hook("guard-bash.sh", json.dumps({"tool_input": {"command": command}, "cwd": str(cwd)}))
    assert result.returncode == expected, (
        f"{command!r} from {cwd}: expected exit {expected}, got {result.returncode}\n{result.stderr}"
    )
    assert result.stdout == ""
    if expected == 2:
        assert result.stderr.startswith("Blocked: "), result.stderr
    else:
        assert result.stderr == ""


def check_all(checks):
    # Each check starts the hook anew and changes nothing, so they can run side by side.
    with ThreadPoolExecutor() as pool:
        list(pool.map(lambda args: check(*args), checks))


def git(cwd, *args):
    subprocess.run(
        ["git", "-C", str(cwd), "-c", "user.name=Hook Test",
         "-c", "user.email=test@example.com", "-c", "commit.gpgSign=false", *args],
        check=True,
        stdout=subprocess.DEVNULL,
    )


hook_env = {
    **os.environ,
    "PATH": os.pathsep.join((str(Path(sys.executable).parent), os.environ["PATH"])),
    "DATABASE_URL": "postgres://u@localhost/db",
    "PGHOST": "localhost",
    "JEEKER_TEST_REMOTE_DB": "postgres://u@db.example.com/db",
}
with TemporaryDirectory() as temp:
    root = Path(temp)
    repo = root / "repo with spaces"
    (repo / "apps").mkdir(parents=True)
    git(repo, "init", "-q", "-b", "feat/1-x")
    check_all((command, expected, repo) for command, expected in cases)

    for branch in ("main", "develop", "feat/1-x"):
        git(repo, "symbolic-ref", "HEAD", f"refs/heads/{branch}")
        expected = 0 if branch == "feat/1-x" else 2
        for command in ("git commit", "git push -q", "git push origin", "git push origin HEAD",
                        "git push -q 2>&1 | tail -1", "git push >/dev/null 2>&1",
                        "git push &>/dev/null", "git push origin HEAD >/tmp/log",
                        "git push -qo ci.skip origin", "git push --receive-pack git-receive-pack origin",
                        "git push origin HEAD feat/2-y"):
            check_all((
                (command, expected, repo),
                (f'cd "{repo.name}" && {command}', expected, root),
                (command.replace("git ", f'git -C "{repo.name}" ', 1), expected, root),
            ))
    git(repo, "symbolic-ref", "HEAD", "refs/heads/main")
    check("cd - && git commit", 2, repo)  # In zsh the first cd - stays here.
    check("git fetch || git switch -c feat/1-x; git commit -m x", 2, repo)
    check("git fetch || { git switch -c feat/1-x; }; git commit -m x", 2, repo)
    check("git switch -c feat/1-x || exit 1; git commit -m x", 0, repo)
    check("cd missing | git switch -c feat/1-x; git commit -m x", 0, repo)
    check("git switch feat/1-x || git switch -c feat/1-x; git commit -m x", 0, repo)
    check("cd $JEEKER_UNSET_FOLDER && git push -q", 0, repo)
    check("git push origin feat/1-x", 0, repo)
    check("git push origin HEAD:feat/1-x", 0, repo)
    check("git push origin HEAD:refs/tags/main", 0, repo)
    develop = root / "dev"
    (develop / "apps").mkdir(parents=True)
    git(develop, "init", "-qb", "develop")
    git(repo, "symbolic-ref", "HEAD", "refs/heads/feat/1-x")
    check("cd ../dev | cat; git commit -m x", 0, repo)
    check("cd ../dev & sleep 1; git commit -m x", 0, repo)
    # Bash stays in the first folder here and zsh moves, so either one ending badly is a reason to block.
    check("cd ../dev && pnpm dev &\nsleep 1; git commit -m x", 2, repo)
    check("true | cd ../dev; git commit -m x", 2, repo)
    for change in ("true | cd {}", "cd {} && true & wait"):
        check(f"cd /usr; {change.format(shlex.quote(str(repo)))}; rm -rf .", 2, repo)
        check(f"{change.format('/usr')}; rm -rf .", 2, repo)
    check(f"cd /usr && eval 'cd \"{repo}\"' && rm -rf .", 2, repo)
    check(f"cd /usr; cd {shlex.quote(str(repo))}/apps; eval 'cd ..; cd missing'; rm -rf .", 2, repo)
    check(f"cd /usr; cd {shlex.quote(str(repo))} && cd missing; rm -rf .", 2, repo)
    check(f"cd /usr; pushd {shlex.quote(str(repo))}; bash -c 'popd; rm -rf .'", 2, repo)
    check("cd missing || true && rm -rf .", 2, repo)
    check("cd missing || cd /usr; rm -rf .", 0, repo)
    check("git --git-dir=../dev/.git commit -m x", 2, repo)
    check("git --git-dir ../dev/.git --work-tree ../dev commit -m x", 2, repo)
    for branch in ('"$(git branch --show-current)"', "`git rev-parse --abbrev-ref HEAD`",
                   'HEAD:"$(git branch --show-current)"'):
        check(f"git push -u origin {branch}", 0, repo)
        check(f"git push -u origin {branch}", 2, develop)
    check(f'cd "{repo}" && (cd "{develop}" && git status)&&(:) && git commit -m x', 0, root)
    for change in ("switch -c", "checkout -b"):
        check(f"git {change} feat/2-y && git add -A && git commit -m x && git push -q", 0, develop)
        check(f"git {change} feat/2-y && git push origin main", 2, develop)
    (develop / "README.md").touch()
    for checkout in ("-- README.md", "README.md", "HEAD~1 README.md"):
        check(f"git checkout {checkout} && git commit -m x", 2, develop)
    check("git checkout -qb feat/2-y origin/develop && git commit -m x && git push", 0, develop)
    check("git switch - && git commit -m x", 0, develop)
    check("git switch develop && git commit -m x", 2, repo)
    check("git checkout main && git push", 2, repo)
    check("git switch develop && git switch -c feat/3-z && git commit -m x", 0, repo)
    check("git switch --create feat/2-y origin/develop && git commit -m x", 0, develop)
    check("git switch --create=feat/2-y && git commit -m x", 0, develop)
    check("git switch --force-create develop origin/main && git commit -m x", 2, repo)
    check("git push origin @", 2, develop)
    check("git push origin @", 0, repo)
    check("git switch -c feat/2-y && cd apps && git commit -m x", 0, develop)
    check("cd -P apps && git switch develop && cd .. && git commit -m x", 2, repo)
    check("git worktree add -b feat/2-y apps/new && cd apps/new && git commit -m x", 0, develop)
    check("git worktree add apps/new && cd apps/new && git switch develop && git commit -m x", 2, repo)
    check("git worktree add -b feat/2-y apps/new\ncd apps/new/src\ngit commit -m x", 0, develop)
    check("git worktree list | grep new\ncd apps/new\ngit commit -m x", 2, develop)
    check("git worktree add apps/new develop; cd apps/new/src; git commit -m x", 2, repo)
    check("git worktree add -q --detach apps/new develop; cd apps/new; git commit -m x", 0, repo)
    check("git worktree add -fB develop apps/new feat/1-x; git -C apps/new push", 2, repo)
    check("git worktree add ../main\ncd ../main && git push", 2, repo)
    check("git checkout --detach develop && git commit -m x", 0, repo)
    check("git switch -d; git commit -m x", 0, develop)
    check("git switch -d; git switch -; git commit -m x", 2, develop)
    check("cd missing; git commit -m x", 2, develop)
    check("cd ../dev && git commit -m x", 2, root / "deleted-worktree")
    check('cd "$(mktemp -d)"\ngit init -q\ngit commit -m x', 0, develop)
    check("cd missing && git status\ngit commit -m x", 2, develop)
    check("rm -rf ../re*", 2, repo)
    check("cd .. && rm -rf ./[a-z]*", 2, repo)
    check("rm -rf ../de* ../missing-*", 0, repo)
    # A shell remembers the path as typed, so cd .. leaves a link where it was entered.
    (repo / "link").symlink_to(root / "dev" / "apps")
    check("cd link; cd ..; rm -rf .", 2, repo)
    check("cd link/..; rm -rf .", 2, repo)
    check("cd -P link; cd ..; rm -rf .", 0, repo)
    check("cd link; git switch develop && git commit -m x", 2, repo)
    check("git checkout --track origin/develop && git commit -m x", 2, repo)
    check(f"git -C {root}/new switch develop && cd {root}/new && git commit -m x", 2, repo)
    check("pushd ..; rm -rf .", 2, repo / "apps")
    check("pushd ../dev; git commit -m x", 2, repo)
    check("pushd ../dev && popd && git commit -m x", 0, repo)
    check("cd ../dev && cd - && git commit -m x", 0, repo)
    check("rm -rf .", 0, repo / "apps")
    check("rm -rf ..", 2, repo / "apps")
    check('cd .. && rm -rf "$PWD"', 2, repo / "apps")
    check('cd "$(git rev-parse --show-toplevel)" && rm -rf *', 2, repo / "apps")
    check('cd "$(git rev-parse --show-toplevel 2>/dev/null)" && git commit -m x', 2, develop / "apps")
    check(f"rm -rf {shlex.quote(str(hooks.parents[1]))}", 2, root)
    check(f"rm -rf {shlex.quote(str(hooks.parents[1]).upper())}", 2, root)

    remote = {"DATABASE_URL": hook_env["JEEKER_TEST_REMOTE_DB"], "PGHOST": "db.example.com"}
    for command, expected, inherited in (
        ("dbmate up", 2, remote), ("dbmate new add_x", 0, remote), ("dbmate -e OTHER up", 0, remote),
        ("dbmate --env OTHER up", 2, {"OTHER": remote["DATABASE_URL"]}),
        ("DATABASE_URL=postgres://localhost/db dbmate up", 0, remote), ("psql -h localhost", 0, remote),
        ("dbmate --url postgres://localhost/db up", 0, remote),
        ("psql -h localhost", 2, {"PGHOSTADDR": "10.0.0.5"}), ("psql postgres:///db", 2, remote),
        ("PGHOSTADDR=127.0.0.1 psql", 0, {"PGHOSTADDR": "10.0.0.5"}), ("psql --version", 0, remote),
        ("docker compose exec -T db psql -U postgres", 0, remote), ("pnpm test", 0, remote),
    ):
        payload = json.dumps({"tool_input": {"command": command}, "cwd": str(repo)})
        result = run_hook("guard-bash.sh", payload, {**hook_env, **inherited})
        assert result.returncode == expected, (command, inherited, result)

    local_url = "postgres://localhost/db"
    remote_host = "db.example.com"
    remote_url = f"postgres://db_writer:secret@{remote_host}/db"
    file_env = {**hook_env, "TEST_DATABASE_URL": local_url}
    for key in ("DATABASE_URL", "JEEKER_UNSET_FOLDER", "NOT_SET_HERE"):
        file_env.pop(key, None)

    def check_env_file(command, expected, cwd=repo, *, reason="the database address in the env file", **inherited):
        payload = json.dumps({"tool_input": {"command": command}, "cwd": str(cwd)})
        result = run_hook("guard-bash.sh", payload, {**file_env, **inherited})
        assert result.returncode == expected, (command, result.returncode)
        assert result.stdout == ""
        if expected == 2:
            assert result.stderr.startswith(f"Blocked: {reason}")
            assert all(text not in result.stderr for text in (remote_host, "db_writer", "secret"))
        else:
            assert result.stderr == ""

    dotenv = repo / ".env"
    dotenv.write_text(f"DATABASE_URL={remote_url}\n")
    (repo / "local.env").write_text(f"DATABASE_URL={local_url}\n")
    wrapped = ("pnpm exec dbmate up", "npx dbmate up", "timeout 60 dbmate up")
    for command, expected in (
        *((command, 2) for command in wrapped),
        ("dbmate up", 2), ("dbmate status", 2), ("PGHOST=localhost dbmate up", 2),
        ('dbmate --url "$NOT_SET_HERE" up', 2), ('dbmate -u "$NOT_SET_HERE" up', 2),
        ('export DATABASE_URL="$(grep DATABASE_URL .env | cut -d= -f2-)"; dbmate up', 2),
        ('cd apps; dbmate --env-file "$PWD/../.env" up', 2),
        ("dbmate --env-file=local.env up", 2), ("dbmate --env-file local.env --env-file .env up", 0),
        (f"DATABASE_URL={local_url}\ndbmate up", 2),
        (f"(export DATABASE_URL={local_url}); dbmate up", 2),
        (f"echo \"$(DATABASE_URL={local_url}; dbmate up)\"", 2),
        (f"bash -c 'DATABASE_URL={local_url}; dbmate up'", 2),
        ("dbmate new add_x", 0), ("dbmate --version", 0), ("dbmate --help", 0), ("dbmate -v", 0), ("dbmate -h", 0),
        (f"DATABASE_URL={local_url} dbmate up", 0), (f"dbmate --url {local_url} up", 0),
        ('dbmate -u "$TEST_DATABASE_URL" up', 0),
        (f"export DATABASE_URL={local_url}; dbmate up", 0), (f"export DATABASE_URL={local_url} && dbmate up", 0),
        (f"export OTHER=x DATABASE_URL={local_url}; dbmate up", 0),
        (f"export DATABASE_URL={local_url}; bash -c 'dbmate up'", 0),
        (f"export DATABASE_URL={local_url}; dbmate up; unset DATABASE_URL; dbmate up", 2),
        (f"timeout 60 env DATABASE_URL={local_url} dbmate up", 0),
        ("export DATABASE_URL; dbmate up", 2), ("dbmate --env-file local.env up", 0),
        ('dbmate --env-file "$JEEKER_UNSET_FOLDER/.env" up', 0),
        ('cd "$JEEKER_UNSET_FOLDER" && dbmate up', 2),
        ("echo dbmate up", 0), ("cd apps && dbmate up", 0),
        ("docker compose run app dbmate up", 0), ("psql -h localhost", 0),
    ):
        check_env_file(command, expected)
    check_env_file(f'cd "{repo.name}" && dbmate up', 2, root)
    check_env_file(f'(cd "{repo.name}"; dbmate up)', 2, root)
    for url in (local_url, ""):
        check_env_file("dbmate up", 0, DATABASE_URL=url)
    check_env_file("unset DATABASE_URL; dbmate up", 2, DATABASE_URL=local_url)
    check_env_file(f"export DATABASE_URL={local_url}; dbmate up", 0, DATABASE_URL=remote_url)
    check_env_file(f"dbmate --url {local_url} up", 0, DATABASE_URL=remote_url)

    (root / "other").mkdir()
    (root / "other" / ".env").write_text(f"DATABASE_URL={remote_url}\n")
    (repo / "remote.env").write_text(f"DATABASE_URL={remote_url}\n")
    dotenv.write_text(f"DATABASE_URL={local_url}\nOTHER={remote_url}\n")
    for command in wrapped:
        check_env_file(command, 0)
    check_env_file(f"PGHOST={remote_host} dbmate up", 2, reason="only local databases are allowed")
    check_env_file("dbmate --env-file ../other/.env up", 2)
    check_env_file("dbmate --env-file missing --env-file remote.env up", 2)
    for option in ("-e OTHER", "--env OTHER", "--env=OTHER", "-e OTHER --env-file local.env --env-file .env"):
        check_env_file(f"dbmate {option} up", 2)
    check_env_file("dbmate up", 0)
    check_env_file("unset DATABASE_URL; dbmate up", 0, DATABASE_URL=remote_url)
    dotenv.write_text("DATABASE_URL=\n")
    check_env_file("dbmate --env-file .env --env-file remote.env up", 0)
    (repo / "apps" / ".env").mkdir()
    check_env_file("cd apps && dbmate up", 0)

    for host, expected in ((remote_host, 2), ("localhost", 0)):
        url = f"postgres://db_writer:secret@{host}/db"
        dotenv.write_bytes(b"# caf\xe9\n" + f"DATABASE_URL={url}\n".encode())
        check_env_file("dbmate up", expected)
        for form in (
            f'DATABASE_URL="{url}"\n', f"DATABASE_URL='{url}'\n", f'DATABASE_URL="{url}\n"\n',
            f"export DATABASE_URL={url}\n",
            f"DATABASE_URL = {url}\n", f"DATABASE_URL: {url}\n",
            f"DATABASE_URL={url} # address\n# DATABASE_URL={local_url}\n", f"OTHER=abc\r\nDATABASE_URL={url}\r\n",
            f"DATABASE_URL={remote_url if not expected else local_url}\nDATABASE_URL={url}\n",
            f'HOST={host}\nDATABASE_URL="postgres://db_writer:secret@${{HOST}}/db"\n',
            f"HOST={host}\nDATABASE_URL=postgres://db_writer:secret@$HOST/db\n",
        ):
            dotenv.write_bytes(form.encode())
            check_env_file("dbmate up", expected)
        for quote in ('"', "'"):
            dotenv.write_text(f"OTHER={quote}first line\nDATABASE_URL={url}\nlast line{quote}\n")
            check_env_file("dbmate up", 0)

    for url, expected in (
        ("postgresql:///db?host=%2Ftmp", 0),
        ("postgresql:///db?host=%2Fcloudsql%2Fproject", 2),
        ("postgres://db_writer:secret@localhost/db?sslmode=require", 2),
    ):
        dotenv.write_text(f"DATABASE_URL={url}\n")
        check_env_file("dbmate up", expected)
    dotenv.write_text(f"DATABASE_URL={local_url}\t# {remote_url}\n")
    check_env_file("dbmate up", 0)

    unreadable = run_hook("guard-bash.sh", "{invalid")
    assert unreadable.returncode == 2 and unreadable.stderr.startswith("Blocked: "), unreadable
    no_python = run_hook("guard-bash.sh", "{}", {**os.environ, "PATH": temp})
    assert no_python.returncode == 2 and "python3" in no_python.stderr, no_python

    migrations = Path("database/migrations")
    (repo / migrations).mkdir(parents=True)
    committed = migrations / "001_example.sql"
    (repo / committed).write_text("select 1;\n")
    git(repo, "add", str(committed))
    git(repo, "commit", "-qm", "Add test migration")
    git(repo, "update-ref", "refs/remotes/origin/develop", "HEAD")
    worktree = root / "linked worktree"
    git(repo, "worktree", "add", "-qb", "feat/2-linked", str(worktree))
    check("rm -rf '../repo with spaces'", 2, worktree)
    check("rm -rf ../dev", 0, worktree)
    check("cd '../linked worktree' && rm -rf *", 2, repo)
    check("cd '../linked worktree/database'; cd missing; rm -rf ..", 2, repo)
    check("rm -rf '../linked worktree'", 0, repo)
    check("cd ../dev && rm -rf *", 0, repo)
    git(repo, "switch", "-qc", "develop")
    git(repo, "switch", "-q", "feat/1-x")
    check("git switch - && git commit -m x", 2, repo)
    check("git checkout - && git checkout - && git commit -m x", 0, repo)
    check("git switch develop; git switch -; git switch -; git commit -m x", 2, repo)
    new = migrations / "002_example.sql"
    (worktree / new).write_text("select 2;\n")
    for path, expected in ((committed, 2), (new, 0)):
        result = run_hook(
            "protect-files.sh", json.dumps({"tool_input": {"file_path": str(worktree / path)}}),
            {**os.environ, "CLAUDE_PROJECT_DIR": str(repo)},
        )
        assert result.returncode == expected, (path, result)
    result = run_hook("protect-files.sh", json.dumps({"tool_input": {"file_path": str(committed)}}), cwd=worktree)
    assert result.returncode == 2, result
    git(worktree, "add", str(new))
    git(worktree, "commit", "-qm", "Add branch migration")
    result = run_hook(
        "protect-files.sh", json.dumps({"tool_input": {"file_path": str(worktree / new)}}),
        {**os.environ, "CLAUDE_PROJECT_DIR": str(repo)},
    )
    assert result.returncode == 0, result

print(f"All {len(cases)} command cases, branch, wrapper and worktree checks passed.")
