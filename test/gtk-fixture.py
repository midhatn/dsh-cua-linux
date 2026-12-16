#!/usr/bin/env python3
"""Minimal GTK3 interactive fixture window for end-to-end CUA testing."""
import os
import signal
import sys

os.environ.setdefault("GTK_MODULES", "gail:atk-bridge")
os.environ.setdefault("NO_AT_BRIDGE", "0")

import gi  # noqa: E402

gi.require_version("Gtk", "3.0")
from gi.repository import Gtk  # noqa: E402


class FixtureWindow(Gtk.Window):
    def __init__(self) -> None:
        super().__init__(title="DSH CUA Linux Test Fixture")
        self.set_default_size(520, 360)
        self.move(120, 100)
        self.clicks = 0

        box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=10)
        box.set_border_width(16)
        self.add(box)

        self.status = Gtk.Label(label="Clicks: 0")
        box.pack_start(self.status, False, False, 0)

        self.btn = Gtk.Button(label="Increment Counter")
        self.btn.connect("clicked", self.on_click)
        box.pack_start(self.btn, False, False, 0)

        self.entry = Gtk.Entry()
        self.entry.set_placeholder_text("Type here")
        self.entry.set_text("initial")
        box.pack_start(self.entry, False, False, 0)

        self.check = Gtk.CheckButton(label="Enable Turbo")
        box.pack_start(self.check, False, False, 0)

        self.scale = Gtk.Scale.new_with_range(Gtk.Orientation.HORIZONTAL, 0, 100, 1)
        self.scale.set_value(25)
        box.pack_start(self.scale, False, False, 0)

        self.connect("destroy", Gtk.main_quit)
        self.show_all()
        print(f"FIXTURE_READY pid={os.getpid()}", flush=True)

    def on_click(self, _widget) -> None:
        self.clicks += 1
        self.status.set_text(f"Clicks: {self.clicks}")


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, lambda *_: Gtk.main_quit())
    FixtureWindow()
    Gtk.main()
