# Coding standards

Read this file when you review a change to JavaScript or TypeScript code, or before you open a pull request.
It lists the judgement calls that `alint` makes. `pnpm lint`, the typecheck, and the tests do not find these faults.

`alint.config.ts` enables the `js/recommended` rules. Their source is `@alint-js/plugin-js`, and a language model does the review.
The `alint` workflow runs only on pull requests to `main`. For other pull requests, the reviewer applies this file by hand.

For each finding, name the rule and the declaration. If you are not sure that the fault is real, do not report it.

## Comments

### `js/no-redundant-jsdoc`

Report JSDoc that repeats the name, the signature, or the body of a declaration.
Typical examples are "Use when", "Expects", and "Returns" sections that list parameter names and types.

Keep a comment that states a fact the code cannot show. Examples are a protocol limit, a failure mode, an ordering rule, or a removal condition.
The JSDoc rules in [`enforce-rules-for-typescript`](.agents/skills/enforce-rules-for-typescript/SKILL.md) tell which declarations need JSDoc.

## Function and variable boundaries

### `js/no-vacuous-function`

Report a function that only forwards its parameters, wraps one expression, or does one null or primitive type check.
Put the body at the call sites.

Keep a function that owns a policy, a protocol translation, error handling, a cleanup, or a repeated rule that is unclear inline.
A shorter spelling or possible future growth is not a reason to keep it.

### `js/no-trivial-wrapper-stack`

Report a chain of two or more local functions that only pass the same operation down. Merge the chain into one function.

Keep a wrapper that adds a boundary, such as a retry, a cache, a transaction, an error conversion, or a stable public API.

### `js/no-redundant-binding`

Report a local name that only renames an existing variable or a dotted property, for example `const store = props.store`.
Use the source expression directly.

Keep a binding when direct use changes the behavior or loses a type narrowing. A snapshot of a value that changes later is an example.
A call result, a computed value, and an indexed lookup are not findings.

## Loose input

These two rules often report the same helpers. AIRI uses Valibot for schemas, so replace the helpers with one Valibot schema near its consumer.

Both rules need a group of two or more helpers. One inline check, a shared parser module, and domain validation are not findings.

### `js/inline-miniature-normalizer`

Report a group of local helpers that read or narrow `unknown` or JSON-like values, such as `asRecord`, `readString`, and `toFiniteNumber`.
Include the function that calls these helpers to build the typed object.

### `js/no-private-schema-toolkit`

Report a group of local helpers that together make a private schema layer.
Examples are required-field wrappers with generic errors, and small functions that return JSON Schema fragments.

## Module layers

### `js/no-mixed-layers-without-abstraction`

Report a feature that also owns the details of an external integration, such as an SDK, an API, or a connection.
The fault is present when all of these conditions are true:

- The file accesses the external capability directly.
- The file owns two or more integration tasks that can change or be reused separately.
- The feature code must know the request, response, or failure details to do its own work.

Move the integration tasks behind one module. Give that module operations that a caller can use without these details.

Keep one simple external call in the feature. Also keep a focused integration module whole, because its retry, pagination, and decoding belong together.

## Tests

### `js/no-config-file-tests`

Report a test file that only repeats values from a configuration file, such as `package.json`, `vite.config.ts`, or `eslint.config.ts`.
Delete the test. If the configuration contains logic, move the logic to its own module and test that module.

Keep a test that runs the tool on a fixture, or that proves a rule between two files.

`alint.config.ts` ignores `*.test.*` and `*.spec.*` files, so the reviewer is the only check for this rule.
