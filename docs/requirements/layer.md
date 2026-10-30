### REQ-LAY-1 — The `stack/requirements` layer is opt-in and holds the rules for requirements that come from a product owner
- **kind:** info
- **depends:** VEN-BOOT-4

The layer is selected through `--layers`, like every stack layer; a project that does not select it receives none of its text.
It holds the rules for writing functional and non-functional requirements and for implementing them in a repository, and it sits on top of the facts of `stack/docs`.

### REQ-LAY-2 — The layer applies to a project whose requirements come from a product owner
- **kind:** info
- **depends:** REQ-LAY-1

The criterion is the origin of the requirements: they are stated by a product owner and not by the code.
A project whose facts are its own contract, where what the system does and how it does it coincide, uses plain `stack/docs` and does not select this layer.
The layer text gives this criterion and no list of project types, and it names no concrete project.

### REQ-LAY-3 — The layer requires `stack/docs` through its manifest
- **kind:** req
- **depends:** REQ-LAY-1, VEN-LREQ-1, VEN-LREQ-3, VEN-LREQ-4, VEN-LREQ-6

`stack/requirements/layer.json` has the top-level key `requires` with the single entry `stack/docs`. Selecting `stack/requirements` therefore selects `stack/docs`, announced on one line, and a selection that keeps `stack/requirements` and drops `stack/docs` is refused.

### REQ-LAY-4 — `--layers` accepts `stack/requirements` and the effective set includes `stack/docs`
- **kind:** req
- **depends:** REQ-LAY-3, VEN-BOOT-4, VEN-LREQ-3, VEN-LREQ-5

A run with `--layers core,stack/requirements` is valid and vendors the layer. Its effective set also contains `stack/docs`, so the consumer receives both layers.

### REQ-LAY-5 — A functional requirement states what the system does, as behaviour a user sees
- **kind:** info
- **depends:** REQ-LAY-1

A functional requirement (FR) describes a behaviour that a user of the product can observe.
It does not describe how the behaviour is built.

### REQ-LAY-6 — A non-functional requirement states how well the system does it and under which constraints
- **kind:** info
- **depends:** REQ-LAY-1, REQ-LAY-5

A non-functional requirement (NFR) covers a quality or a constraint such as security, speed, availability or accessibility.
An NFR names a concrete standard or a measurable target, for example a named standard at a named level, and never a general wish.

### REQ-LAY-7 — A requirement states the owner's requirement only
- **kind:** info
- **depends:** REQ-LAY-5, REQ-LAY-6

A value chosen while implementing, such as a timeout or a limit that the owner did not ask for, is written in the implementation fact and not in the requirement.

### REQ-LAY-8 — The layer document has one named section for writing requirements and one for using them
- **kind:** req
- **depends:** REQ-LAY-1

The writing section holds the rules for the repository that keeps the requirements package. The using section holds the rules for a repository that implements requirements.
One repository can be both and then follows both sections.
### REQ-LAY-9 — The layer is listed wherever the repository lists its layers
- **kind:** req
- **depends:** REQ-LAY-1, MAP-STK-7

`README.md` names `stack/requirements` in its description of the stack layers, as an opt-in layer that requires `stack/docs`, and the layer set of MAP-STK-7 includes it.
