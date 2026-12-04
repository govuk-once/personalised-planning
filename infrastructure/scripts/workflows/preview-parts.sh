# shellcheck shell=bash

new_parts() {
  case "$1" in
    frontend) echo "the website" ;;
    everything) echo "the website, backend, agents and service graph" ;;
  esac
}

shared_parts() {
  case "$1" in
    frontend) echo "the backend, agents, service graph, firewall and password" ;;
    everything) echo "the firewall and password" ;;
  esac
}

took() {
  echo "$((SECONDS / 60)) min $((SECONDS % 60)) s"
}

summary_of() {
  case "$1" in
    ready)
      printf '### Preview `%s` is ready\n\n' "$NAME"
      printf -- '- New: %s\n' "$(new_parts "$KIND")"
      printf -- '- From `previews`: %s\n' "$(shared_parts "$KIND")"
      printf -- '- Commit `%s`, %s\n' "${COMMIT:0:7}" "$(took)"
      ;;
    deleted) printf '### Preview `%s` was deleted\n' "$NAME" ;;
    absent) printf '### No preview to delete\n' ;;
    *) printf '### The preview failed: the log says why\n' ;;
  esac
}

summarise() {
  if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
    summary_of "$1" >> "$GITHUB_STEP_SUMMARY"
  fi
}
