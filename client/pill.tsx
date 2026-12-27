import { useActionHandler, type PluginComposerPillItemProps } from "@getpaseo/plugin/client";
import { ComposerPill, Icon, Modal } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { texts } from "../shared/text.ts";
import { Dialog } from "./dialog.tsx";
import { useView } from "./language.ts";

export function QuotaPill({ agentId, theme, layout }: PluginComposerPillItemProps) {
  const t = texts[useView().language];
  const [shown, setShown] = useState(false);
  const open = () => setShown(true);
  useActionHandler("open", open);
  // A dialog, not openPopover: the host caps a popover at 440 px.
  return (
    <>
      {/* The gauge alone; `title` names it for pointers and screen readers. */}
      <ComposerPill icon="Gauge" label="" title={t.open} onPress={open} />
      <Modal
        title={t.title}
        icon={<Icon name="Gauge" size={16} color={theme.colors.foregroundMuted} />}
        open={shown}
        onOpenChange={setShown}
      >
        {/* Only a dialog that may scroll is as high as its content; paseo gives any other 85 % of the window. */}
        <Modal.Content scrollable={!layout.compact} contentContainerStyle={{ padding: 0, gap: 0 }}>
          {/* Mounted per open: the content reads for as long as it is mounted. */}
          {shown ? <Dialog agentId={agentId} theme={theme} layout={layout} /> : null}
        </Modal.Content>
      </Modal>
    </>
  );
}
