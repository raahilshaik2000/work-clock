// Draws the app icon at 1024px. Usage: swift icon.swift out.png
import AppKit

let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: 1024, pixelsHigh: 1024, bitsPerSample: 8, samplesPerPixel: 4,
                           hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
NSColor(red: 0x25 / 255, green: 0x7d / 255, blue: 0xe0 / 255, alpha: 1).setFill()
NSBezierPath(roundedRect: NSRect(x: 100, y: 100, width: 824, height: 824), xRadius: 185, yRadius: 185).fill()
NSColor.white.setStroke()
let face = NSBezierPath(ovalIn: NSRect(x: 262, y: 262, width: 500, height: 500))
face.lineWidth = 56
face.stroke()
let hands = NSBezierPath()
hands.move(to: NSPoint(x: 512, y: 660))
hands.line(to: NSPoint(x: 512, y: 512))
hands.line(to: NSPoint(x: 612, y: 440))
hands.lineWidth = 56
hands.lineCapStyle = .round
hands.lineJoinStyle = .round
hands.stroke()
try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: CommandLine.arguments[1]))
