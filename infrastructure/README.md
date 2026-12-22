# infrastructure

The whole service as a CDK app. `-c name=<name>` deploys a separate copy of it as the stacks
`pp-<name>` (eu-west-2) and `pp-<name>-firewall` (us-east-1).

What it deploys, how the code is laid out and how changes are deployed:
[docs/deployment.md](../docs/deployment.md).

## Deploy

Making a copy needs a fine-grained GitHub token for this repository with read access to Contents,
Metadata and Administration, and write access to Webhooks. Amplify builds the website from
GitHub: `main`, or the branch given with `-c branch=<branch>`. Push it first.

```sh
npm ci && npm run install-sources
eval "$(gds-cli aws <admin role> -r eu-west-2 -e)"
NAME=<name>

# Create
npx cdk deploy --all -c name="$NAME" --require-approval never \
  --parameters "pp-$NAME:GitHubToken=<token>" \
  --parameters "pp-$NAME:WebsitePassword=<password>" \
  --parameters "pp-$NAME:AlarmEmail=<email>"

# Update
npx cdk deploy --all -c name="$NAME" --require-approval never

# Delete
npx cdk destroy --all -c name="$NAME" --force
```

CloudFormation keeps those three values for later deploys. A deploy rebuilds the
website only when the commit is new. Settings and their defaults are in
`lib/settings/defaults.ts`; override one with `-c <setting>=<value>` on every deploy, or keep a
copy's own in `clones/<name>.json`.

## Locally

From the repository root, with `AWS_PROFILE` set to your gds-cli role:

```sh
make local-setup
make local
```

Needs Docker and AWS SAM CLI 1.173+.

## Checks

`npm run check` (types, lint, format) and `npm run lint:sh`. After changing the service graph's
tools, `npm run tool-schemas`.

Each copy's Worker reserves 100 of the account's Lambda concurrency (a preview's reserves 10), and
each copy uses one of the region's 5 X-Ray resource policies.
