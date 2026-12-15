---
inclusion: always
---

# Additional Testing Notes

These notes supplement CLAUDE.md, which has the command for running tests.

- Property-based testing uses fast-check.
- Test files in `spec/support/`:
  - `componentGroup.spec.mjs` - ComponentGroup model
  - `pose.spec.mjs` - Pose model
  - `layoutLayer.spec.mjs` - LayoutLayer model
  - `utils.spec.mjs` - anything in `src/utils/utils.js`
  - `something.spec.mjs` - LayoutController and other components
- Add LayoutController tests inside the existing `describe("LayoutController")` group.
- Use the real (not mocked) LayoutController in tests.
