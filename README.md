# RapidoForm Trigger for n8n

Run an n8n workflow when a respondent completes a [RapidoForm](https://www.rapidoform.com) form. The trigger registers a signed HTTPS webhook on activation and removes its own registration on deactivation.

## Installation and compatibility

This community node requires a RapidoForm API with signed webhook registration. It has been tested with self-hosted n8n 2.50.20 in a sandbox. RapidoForm Trigger is published as a verified community node.

**Self-hosted n8n.** Check the [published package](https://www.npmjs.com/package/n8n-nodes-rapidoform) and its GitHub provenance using `npm view n8n-nodes-rapidoform version dist.attestations`. If the package is available and has provenance, open **Settings → Community nodes → Install** on your self-hosted n8n instance and enter `n8n-nodes-rapidoform`. Review the permissions and install the package. See the [n8n installation guide](https://docs.n8n.io/integrations/community-nodes/installation/) for self-hosting options.

**n8n Cloud.** An instance owner or admin can open the nodes panel on the canvas, search for **RapidoForm** and select **RapidoForm Trigger** under **More from the community**. Select **Install** to make the node available to all members of the instance. If it is missing, check that [verified community nodes](https://docs.n8n.io/integrations/community-nodes/installation-and-management/install-verified-community-nodes/) are enabled in Instance settings.

## Connect a form

1. Use a writable owner or admin account that created the form. Use a test form with synthetic responses first. Everyone who can inspect workflow executions may see the data sent by your form.
2. Configure public HTTPS addresses for both the n8n editor and the active webhook service. Self-hosted operators should check the editor base URL, webhook URL and reverse proxy configuration. An HTTP test URL on localhost cannot receive a submission.
3. Start a workflow, search for **RapidoForm Trigger** and choose **Connect to RapidoForm**. In RapidoForm, open **Account settings → Workspace & billing** and copy your API key. Enter your RapidoForm account email and API key in the credential dialog. Never paste an API key into a workflow expression.
4. Choose your form. The picker uses pages of ten forms up to 1,000 results. If your form is missing, check the workspace and the account that created it. You can also use an expression returning the numeric form ID.
5. Choose **Simplify Answers** and optionally add **Only Answers** under **Additional Options**. Test the trigger. Submit a completed response. Compare one row in **Executions → Output** with the original answers. Use a separate test form when your automation sends messages or changes downstream records.
6. Publish the workflow when ready to collect submissions. Unpublish it before changing credentials, replacing the API key or moving the editor. Confirm the subscription is removed from RapidoForm.

## Output

With **Simplify Answers** and **Only Answers** enabled, one submission becomes a single item. Question titles are keys. Duplicate labels get numbered so each answer remains accessible. False, zero and blank text retain their values. Turning off **Simplify Answers** keeps the question and response objects in an array. Turning off **Only Answers** adds the form ID and name. The trigger sends the form webhook payload and does not copy media files.

## Example workflow

Create a test form with a short text question called **Subject** and a numeric question called **Score**. Connect **RapidoForm Trigger** to an **If** node. Enable **Simplify Answers** and **Only Answers**. In the If node, use the number comparison **is equal to** with `{{ $json.Score }}` and `0`. Submit a response with **Subject** set to **Trial** and **Score** set to **0**. The true branch should receive one item with both values. Check that a second submission with a positive score uses the false branch before attaching an action.

## Troubleshooting

Registration requires signing support and HTTPS. If activation is interrupted, check the form’s existing webhook before retrying. The trigger reuses a matching active signed registration. A paused, conflicting, or changed subscription requires review in RapidoForm. Signed data from another form is rejected. A retry of a successful delivery can run downstream steps again. Make side effects idempotent before replaying events.

## Development

Use Node.js 24 and npm 11. Run `npm ci --ignore-scripts`, `npm run lint` and `npm test` to check the trigger locally. The tests generate synthetic inputs in memory and require no account credentials. To check the release contents, run `npm pack` followed by `node test/check-package.cjs`.

## Release verification

Run `npx --yes --ignore-scripts @n8n/scan-community-package@1.9.0 .` after building. The **Publish RapidoForm Trigger** workflow on the main branch defaults to checks only. Publishing requires npm trusted publishing for `publish.yml` and an explicit selection of the publish option. The workflow checks the archive, rebuilds it in the publishing job, compares both digests and verifies the exact npm release with n8n's scanner. If verification fails after publication, check the existing registry version before attempting another release. Submit the public package URL to the [n8n Creator Portal](https://creators.n8n.io/nodes) only after checking provenance and installation.

## Support and license

[Report an issue](https://github.com/cinchdatasolutions/n8n-nodes-rapidoform/issues) with your n8n version and steps to reproduce it. Omit credentials, webhook URLs and respondent data. This package is licensed under the [MIT license](LICENSE).
