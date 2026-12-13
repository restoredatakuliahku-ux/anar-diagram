# FlowForge v1.0 User Guide

FlowForge is a fast, lightweight, **100% offline-first** desktop diagramming application for Windows 10+, macOS 12+, and Ubuntu 22.04+.

## 1. Quick Start (< 3 Minutes)
1. **Pick a Template or Blank Canvas:** Click the **Home** icon in the title bar to open the *Welcome Screen* featuring 10 starter templates (Flowchart, Business Swimlane, ERD, UML Class, UML Sequence, Network Topology, Cloud VPC, Org Chart, Mind Map, and Kanban).
2. **Place Shapes:**
   - **Drag & Drop** any shape from the left **Library** panel onto the canvas,
   - **Click** a shape then click on the canvas, or
   - **Double-Click** a library card to insert it at viewport center.
3. **Smart Connectors:**
   - Hover over a shape to reveal blue connection ports and drag to another shape/port.
   - Click one of the **4 blue quick-create arrows** around a shape or press **`Tab`** to create and connect the next shape automatically.
   - Press **`C`** to switch to the Connector tool.
4. **Inline Text & Styling:**
   - **Double-click** any shape or connector to edit text inline (`Shift+Enter` for new lines, `- ` for bullet lists).
   - Use the right-hand **4-tab Inspector** (`Style | Text | Arrange | Data`) for fills, gradients, shadows, sketch mode, typography, layers, WCAG Alt Text, and multi-page **Page Links**.

## 2. Specialized Diagram Modes
- **Diagram Mode Switcher:** Select `Flowchart`, `UML Class`, `UML Sequence`, `UML Use Case`, `ERD`, or `Network` in the title bar to prioritize relevant libraries and default connector presets while keeping all shapes freely mixable.
- **UML Class:** Edit stereotypes (`«interface»`, `«abstract»`, `«enum»`), attributes, and methods inline (`Enter` adds a row; `+ name: Type` syntax is parsed automatically). Invalid UML relations are highlighted with syntax warnings.
- **UML Sequence:** Messages snap to vertical lifeline stems ordered by `Y`, automatically generating **activation bars** and extending lifelines as needed.
- **ERD (Crow's Foot & Chen):** Manage `PK`/`FK` columns with SQL type autocomplete and one-click Crow's Foot relation presets.
- **Containers:** Drag shapes into `UML Package`, `System Boundary`, `Sequence Fragment`, or `Subnet/VLAN` containers; moving a container moves all nested descendants together in one undo step.

## 3. Images, Custom Shape Studio & Quick Workflows
- **Interactive Image & SVG Import:** Click **Import SVG/Image** in the title bar, drag `PNG`/`JPG`/`WebP`/`SVG` files directly onto the canvas, or paste screenshots via **`Ctrl/Cmd+V`**. Configure fit modes (`Contain` / `Cover` / `Stretch`), frames, original aspect ratio, and optional captions in the Inspector.
- **Multi-Line Connector Labels:** Double-click any connector (or press **`Enter` / `F2`**) to edit labels inline (`Shift+Enter` for line breaks, `Enter` to save). Use the **Connector Floating Mini-Toolbar** for instant Label, Routing (`Straight`/`Orthogonal`/`Curved`), Dashed toggle, Swap Arrows, and Delete actions.
- **Custom Shape Studio v2:** Click **`+ Baru`** under **Custom Shapes** in the left Library panel to draw shapes visually with **Edit Points**, **Polygon Pen**, **Freehand Draw**, **Connection Ports**, or `.svg` import. Save per-project (`.ffd`), globally in the app, or both — and edit/delete anytime with safe canvas fallback.
- **Quick Inline Renaming:** Click the document title in the Title Bar to rename the project, double-click page tabs in the Status Bar to rename pages, and double-click container/swimlane headers to rename titles directly on canvas.

## 4. Save / Save As, Crash Recovery & Export
- **Desktop-Style Save & Save As (Visio/Word Workflow):**
  - **`Ctrl/Cmd+S` (Save):** prompts for save location & filename on the first save, then overwrites in-place on subsequent saves without silent auto-downloads.
  - **`Ctrl/Cmd+Shift+S` (Save As):** always opens the location picker to save a new `.ffd` file.
  - **`Ctrl/Cmd+O` (Open)** or **Drag-and-Drop `.ffd` / `.json`** files directly onto the app window.
- **30-Second Autosave & Crash Recovery:** Unsaved sessions are automatically persisted locally every 30 seconds and offered for one-click recovery after unexpected shutdowns.
- **Local Version Snapshots:** Open **`⋯` (More Options)** → **Version History** to capture labeled snapshots and roll back anytime.
- **Export (`Ctrl/Cmd+E`) & Print (`Ctrl/Cmd+P`):** Export to **Vector SVG**, **PNG (1x/2x/4x, transparent)**, **JPG**, **Vector PDF (active page or all pages)**, and **JSON**.

## 5. Shortcuts & Command Palette
Press **`?`** or **`F1`** anytime for the interactive shortcut cheatsheet, or **`Ctrl/Cmd+K`** to search actions, shapes, and pages in the **Command Palette**.
