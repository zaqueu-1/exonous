# Terraform / OpenTofu

## Layout

- One root module per environment, shared code in `modules/`.
- Pin the CLI version and every provider; commit `.terraform.lock.hcl`.
- Names and tags come from variables, not literals buried in resources.

## State

- Remote backend with locking and encryption at rest; never commit state or `*.tfvars` holding secrets.
- Secrets come from env or a secret manager. A `sensitive` output is hidden in the CLI but still stored in state, so restrict state access.

## Resource hygiene

- `for_each` over `count`: addresses stay stable when an item leaves the middle of the list.
- `lifecycle { prevent_destroy = true }` on data stores; `create_before_destroy` where replacement must not drop traffic.
- Refactor with `moved` blocks, not destroy/create.

## CI

```bash
terraform fmt -check -recursive
terraform validate
terraform plan -out=tfplan   # reviewed
terraform apply tfplan       # applies exactly the reviewed plan
```

- Add a policy/security scanner (tfsec, checkov or similar) as a required check.
- Production apply needs human approval.

## Anti-patterns

Local state shared by copy; unpinned providers; `apply` without a saved plan; `-target` as routine workflow; drift fixed in the console.

Related: **exo-infra** for platform choices; **techne:delivery** deployment ref for pipeline stages.
