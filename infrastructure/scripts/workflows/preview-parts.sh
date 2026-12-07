# shellcheck shell=bash

new_parts() {
  case "$1" in
    frontend) echo "the website" ;;
    everything) echo "the website, the Api, Worker and jobs table, both agents and the service graph" ;;
  esac
}

shared_parts() {
  case "$1" in
    frontend) echo "the Api, Worker and jobs table, both agents, the service graph, the firewall, the password and browser monitoring" ;;
    everything) echo "the firewall, the password and browser monitoring" ;;
  esac
}
