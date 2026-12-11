import { assert, describe, it } from "@effect/vitest";

import {
  T3_CODE_BROWSER_TOOL_INSTRUCTIONS,
  T3_CODE_DEVICE_TOOL_INSTRUCTIONS,
  T3_CODE_MACHINE_TOOL_INSTRUCTIONS,
  T3_NO_GATED_TOOLS,
  T3_CODE_ORCHESTRATION_INSTRUCTIONS,
  t3AcpPromptWithInstructions,
  t3OrchestrationPrompt,
  t3OrchestrationSystemPrompt,
} from "./orchestrationInstructions.ts";

describe("T3 device instructions", () => {
  it.each([
    ["device", "## T3 Code devices"],
    ["machines", "## T3 Code machines"],
    ["browser", "## T3 Code browser"],
  ] as const)(
    "reach OpenCode and Cursor only when the session holds %s access",
    (tool, heading) => {
      const prompt = (input: {
        readonly granted: boolean;
        readonly orchestrationDelivered: boolean;
        readonly delivered: boolean;
      }) =>
        t3OrchestrationPrompt({
          prompt: "Check the login screen.",
          hasT3Mcp: true,
          tools: { ...T3_NO_GATED_TOOLS, [tool]: input.granted },
          orchestrationDelivered: input.orchestrationDelivered,
          toolsDelivered: { ...T3_NO_GATED_TOOLS, [tool]: input.delivered },
        });
      const block =
        tool === "device"
          ? T3_CODE_DEVICE_TOOL_INSTRUCTIONS
          : tool === "machines"
            ? T3_CODE_MACHINE_TOOL_INSTRUCTIONS
            : T3_CODE_BROWSER_TOOL_INSTRUCTIONS.trim();
      assert.include(
        t3OrchestrationSystemPrompt(true, { ...T3_NO_GATED_TOOLS, [tool]: true }),
        block,
      );
      assert.notInclude(t3OrchestrationSystemPrompt(true, T3_NO_GATED_TOOLS), heading);
      assert.isUndefined(
        t3OrchestrationSystemPrompt(false, { browser: true, device: true, machines: true }),
      );

      assert.include(
        prompt({ granted: true, orchestrationDelivered: false, delivered: false }),
        block,
      );
      assert.notInclude(
        prompt({ granted: false, orchestrationDelivered: false, delivered: false }),
        heading,
      );

      const late = prompt({ granted: true, orchestrationDelivered: true, delivered: false });
      assert.include(late, block);
      assert.notInclude(late, T3_CODE_ORCHESTRATION_INSTRUCTIONS.trim());
      assert.equal(
        prompt({ granted: true, orchestrationDelivered: true, delivered: true }),
        "Check the login screen.",
      );
    },
  );

  it("send a provider's own guidance to a conversation that already had the rest", () => {
    const providerRun = (providerInstructionsDelivered: boolean) =>
      t3OrchestrationPrompt({
        prompt: "Check the login screen.",
        hasT3Mcp: true,
        tools: T3_NO_GATED_TOOLS,
        orchestrationDelivered: true,
        toolsDelivered: T3_NO_GATED_TOOLS,
        providerInstructions: "Mark awaited shells.",
        providerInstructionsDelivered,
      });
    assert.include(providerRun(false), "Mark awaited shells.");
    assert.notInclude(providerRun(false), T3_CODE_ORCHESTRATION_INSTRUCTIONS.trim());
    assert.equal(providerRun(true), "Check the login screen.");
  });

  it("reach ACP agents again when tool access changes mid-thread", () => {
    const state = {
      interactionMode: "default",
      hasT3Mcp: true,
      tools: T3_NO_GATED_TOOLS,
    } as const;
    const withDevices = t3AcpPromptWithInstructions({
      prompt: "Check the login screen.",
      state: { ...state, tools: { ...state.tools, device: true } },
      previousState: state,
    });
    for (const hasBrowserTools of [false, true]) {
      const next = { ...state, tools: { ...state.tools, browser: hasBrowserTools } };
      const text = t3AcpPromptWithInstructions({
        prompt: "Hi.",
        state: next,
        previousState: state,
      });
      assert.equal(text.includes("## T3 Code browser"), hasBrowserTools);
      assert.equal(
        t3AcpPromptWithInstructions({ prompt: "Again.", state: next, previousState: next }),
        "Again.",
      );
      assert.notInclude(
        t3AcpPromptWithInstructions({
          prompt: "No browser.",
          state,
          previousState: { ...state, tools: { ...state.tools, browser: true } },
        }),
        "## T3 Code browser",
      );
    }
    assert.include(withDevices, T3_CODE_DEVICE_TOOL_INSTRUCTIONS);
    const withMachines = t3AcpPromptWithInstructions({
      prompt: "Create a VM.",
      state: { ...state, tools: { ...state.tools, machines: true } },
      previousState: state,
    });
    assert.include(withMachines, T3_CODE_MACHINE_TOOL_INSTRUCTIONS);
    assert.equal(
      t3AcpPromptWithInstructions({ prompt: "Again.", state, previousState: state }),
      "Again.",
    );
    assert.notInclude(t3AcpPromptWithInstructions({ prompt: "Hi.", state }), "## T3 Code devices");
    const withProxy = t3AcpPromptWithInstructions({
      prompt: "Render a chart.",
      state: { ...state, toolExposure: "deferred-proxy" },
    });
    assert.include(withProxy, "including `delegate_task`");
    assert.include(withProxy, "tool_call({ name, arguments })");
    assert.notInclude(t3AcpPromptWithInstructions({ prompt: "Hi.", state }), "tool_call(");
  });
});
