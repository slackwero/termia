#!/bin/sh
# Un «gh» falso para las pruebas: responde según los argumentos.
case "$1 $2" in
  "pr list")
    cat <<'JSON'
[
 {"number":12,"title":"Arreglar la integración continua","headRefName":"fix/ci","author":{"login":"ana"},"isDraft":false,"url":"https://github.com/ejemplo/proj/pull/12","updatedAt":"2026-11-20T10:00:00Z","reviewDecision":"","statusCheckRollup":[{"status":"COMPLETED","conclusion":"FAILURE"}]},
 {"number":7,"title":"Documentar la instalación","headRefName":"docs/instalar","author":{"login":"luis"},"isDraft":true,"url":"https://github.com/ejemplo/proj/pull/7","updatedAt":"2026-11-19T10:00:00Z","reviewDecision":"","statusCheckRollup":[]}
]
JSON
    ;;
  "run list")
    echo '[{"databaseId":99,"status":"completed","conclusion":"failure","url":"https://github.com/ejemplo/proj/actions/runs/99","headBranch":"fix/ci","updatedAt":"2026-11-20T10:00:00Z"}]'
    ;;
  "run view")
    echo '{"jobs":[{"name":"test","conclusion":"failure","url":"https://github.com/ejemplo/proj/actions/runs/99/job/1","steps":[{"name":"npm test","conclusion":"failure"}]}]}'
    ;;
  *)
    echo "uso no previsto: $*" >&2
    exit 1
    ;;
esac
