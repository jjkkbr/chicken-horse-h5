# Build P3 prop sprite sheets for the prototype (Windows PowerShell).
# Usage: powershell -ExecutionPolicy Bypass -File tools/build_props.ps1 [-SourceRoot <PackBlocks_P3 path>]
param([string]$SourceRoot = '')
Add-Type -AssemblyName System.Drawing

$code = @'
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;

public static class PropBuild
{
    public static Bitmap Composite(int w, int h, string[] paths)
    {
        var bmp = new Bitmap(w, h, PixelFormat.Format32bppArgb);
        using (var g = Graphics.FromImage(bmp))
        {
            g.Clear(Color.Transparent);
            g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBicubic;
            foreach (var p in paths)
            {
                using (var im = Image.FromFile(p)) g.DrawImage(im, 0, 0, w, h);
            }
        }
        return bmp;
    }
    public static Rectangle Bounds(Bitmap bmp)
    {
        int w = bmp.Width, h = bmp.Height;
        var rect = new Rectangle(0, 0, w, h);
        var data = bmp.LockBits(rect, ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
        try
        {
            int stride = data.Stride;
            var bytes = new byte[stride * h];
            System.Runtime.InteropServices.Marshal.Copy(data.Scan0, bytes, 0, bytes.Length);
            int minX = w, minY = h, maxX = -1, maxY = -1;
            for (int y = 0; y < h; y++)
            {
                int row = y * stride;
                for (int x = 0; x < w; x++)
                {
                    if (bytes[row + x * 4 + 3] > 8)
                    {
                        if (x < minX) minX = x;
                        if (x > maxX) maxX = x;
                        if (y < minY) minY = y;
                        if (y > maxY) maxY = y;
                    }
                }
            }
            if (maxX < minX || maxY < minY) return new Rectangle(0, 0, w, h);
            return Rectangle.FromLTRB(minX, minY, maxX + 1, maxY + 1);
        }
        finally { bmp.UnlockBits(data); }
    }
    public static Bitmap CropScale(Bitmap bmp, Rectangle r, int targetH, out int frameW, out int frameH)
    {
        frameH = targetH;
        frameW = Math.Max(1, (int)Math.Round(r.Width * (double)targetH / r.Height));
        var outBmp = new Bitmap(frameW, frameH, PixelFormat.Format32bppArgb);
        using (var g = Graphics.FromImage(outBmp))
        {
            g.Clear(Color.Transparent);
            g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBicubic;
            g.SmoothingMode = System.Drawing.Drawing2D.SmoothingMode.HighQuality;
            g.PixelOffsetMode = System.Drawing.Drawing2D.PixelOffsetMode.HighQuality;
            g.DrawImage(bmp, new Rectangle(0, 0, frameW, frameH), r, GraphicsUnit.Pixel);
        }
        return outBmp;
    }
    public static void Pack(List<Bitmap> frames, string outPath)
    {
        int fw = frames[0].Width, fh = frames[0].Height;
        var sheet = new Bitmap(fw * frames.Count, fh, PixelFormat.Format32bppArgb);
        using (var g = Graphics.FromImage(sheet))
        {
            g.Clear(Color.Transparent);
            for (int i = 0; i < frames.Count; i++) g.DrawImageUnscaled(frames[i], i * fw, 0);
        }
        Directory.CreateDirectory(Path.GetDirectoryName(outPath));
        sheet.Save(outPath, ImageFormat.Png);
        sheet.Dispose();
    }
    public static void Icon(Bitmap frame, string outPath, int size)
    {
        var icon = new Bitmap(size, size, PixelFormat.Format32bppArgb);
        using (var g = Graphics.FromImage(icon))
        {
            g.Clear(Color.Transparent);
            g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBicubic;
            double s = Math.Min((size - 10) / (double)frame.Width, (size - 10) / (double)frame.Height);
            int w = (int)Math.Round(frame.Width * s), h = (int)Math.Round(frame.Height * s);
            g.DrawImage(frame, (size - w) / 2, (size - h) / 2, w, h);
        }
        Directory.CreateDirectory(Path.GetDirectoryName(outPath));
        icon.Save(outPath, ImageFormat.Png);
        icon.Dispose();
    }
}
'@
Add-Type -TypeDefinition $code -ReferencedAssemblies System.Drawing

if ($SourceRoot) {
    $SRC = $SourceRoot
} else {
    $BASE = Get-ChildItem 'D:\11.09' -Directory -ErrorAction SilentlyContinue | Where-Object { Test-Path (Join-Path $_.FullName 'PackBlocks_P3') } | Select-Object -First 1
    if (-not $BASE) { throw 'PackBlocks_P3 not found. Pass -SourceRoot <path>.' }
    $SRC = Join-Path $BASE.FullName 'PackBlocks_P3'
}
$OUT = Join-Path $PSScriptRoot '..\prototype\assets\props'
$P1 = Join-Path (Split-Path $SRC -Parent) 'PackBlocks_P1'
New-Item -ItemType Directory -Force -Path $OUT | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $OUT 'icons') | Out-Null

function UnionRect($Comps) {
    $minX=999999; $minY=999999; $maxX=-1; $maxY=-1
    foreach ($c in $Comps) {
        $b=[PropBuild]::Bounds($c)
        if($b.Left -lt $minX){$minX=$b.Left}; if($b.Top -lt $minY){$minY=$b.Top}
        if($b.Right -gt $maxX){$maxX=$b.Right}; if($b.Bottom -gt $maxY){$maxY=$b.Bottom}
    }
    $pad=4
    $minX=[Math]::Max(0,$minX-$pad); $minY=[Math]::Max(0,$minY-$pad)
    $maxX=[Math]::Min($Comps[0].Width,$maxX+$pad); $maxY=[Math]::Min($Comps[0].Height,$maxY+$pad)
    return [System.Drawing.Rectangle]::FromLTRB($minX,$minY,$maxX,$maxY)
}
function PackRect($Comps, $Rect, [int]$TargetH, $Name, [bool]$MakeIcon) {
    $scaled = New-Object 'System.Collections.Generic.List[System.Drawing.Bitmap]'
    $fw=0; $fh=0
    foreach ($c in $Comps) {
        $w=0; $h=0
        $b=[PropBuild]::CropScale($c, $Rect, $TargetH, [ref]$w, [ref]$h)
        $fw=$w; $fh=$h; $scaled.Add($b)
    }
    [PropBuild]::Pack($scaled, (Join-Path $OUT ($Name + '.png')))
    if ($MakeIcon) { [PropBuild]::Icon($scaled[0], (Join-Path $OUT ('icons\' + $Name + '.png')), 96) }
    $info = [PSCustomObject]@{Name=$Name; Frames=$scaled.Count; FW=$fw; FH=$fh; Crop="$($Rect.Width)x$($Rect.Height)"}
    foreach ($b in $scaled) { $b.Dispose() }
    return $info
}
function SingleSheet($SrcPath, [int]$TargetH, $Name) {
    $im = [System.Drawing.Image]::FromFile($SrcPath)
    $w=$im.Width; $h=$im.Height; $im.Dispose()
    $comps = New-Object 'System.Collections.Generic.List[System.Drawing.Bitmap]'
    $comps.Add([PropBuild]::Composite($w,$h,@($SrcPath)))
    $info = PackRect $comps (UnionRect $comps) $TargetH $Name $true
    foreach ($c in $comps) { $c.Dispose() }
    return $info
}

$all = @()

# cannon 960x705, 10 frames
$cannonComps = New-Object 'System.Collections.Generic.List[System.Drawing.Bitmap]'
for ($i=0; $i -lt 10; $i++) {
    $paths = @(
        (Join-Path $SRC ('Cannon\CannonBarrel.{0:D3}.png' -f ($i % 7))),
        (Join-Path $SRC 'Cannon\CannonWheel.000.png'),
        (Join-Path $SRC ('Cannon\CannonSmoke.{0:D3}.png' -f ($i % 10)))
    )
    $cannonComps.Add([PropBuild]::Composite(960,705,$paths))
}
$all += PackRect $cannonComps (UnionRect $cannonComps) 80 'cannon' $true

# flame idle / fire 1920x1080, shared crop
$flameIdleComps = New-Object 'System.Collections.Generic.List[System.Drawing.Bitmap]'
for ($i=0; $i -lt 5; $i++) {
    $paths = @(
        (Join-Path $SRC 'FlameThrower\NewFlameThrowerBody.000.png'),
        (Join-Path $SRC 'FlameThrower\FlameThrowerDial.000.png'),
        (Join-Path $SRC ('FlameThrower\FlameOff.{0:D3}.png' -f $i))
    )
    $flameIdleComps.Add([PropBuild]::Composite(1920,1080,$paths))
}
$flameFireComps = New-Object 'System.Collections.Generic.List[System.Drawing.Bitmap]'
for ($i=0; $i -lt 5; $i++) {
    $paths = @(
        (Join-Path $SRC 'FlameThrower\NewFlameThrowerBody.000.png'),
        (Join-Path $SRC 'FlameThrower\FlameThrowerDial.000.png'),
        (Join-Path $SRC ('FlameThrower\FlameOn.{0:D3}.png' -f ($i % 2))),
        (Join-Path $SRC ('FlameThrower\Flame.{0:D3}.png' -f ($i % 3)))
    )
    $flameFireComps.Add([PropBuild]::Composite(1920,1080,$paths))
}
$flameAll = New-Object 'System.Collections.Generic.List[System.Drawing.Bitmap]'
foreach ($c in $flameIdleComps) { $flameAll.Add($c) }
foreach ($c in $flameFireComps) { $flameAll.Add($c) }
$flameRect = UnionRect $flameAll
$all += PackRect $flameIdleComps $flameRect 110 'flame_idle' $false
$all += PackRect $flameFireComps $flameRect 110 'flame_fire' $true

# oneway door 1920x1080, 7 frames
$doorComps = New-Object 'System.Collections.Generic.List[System.Drawing.Bitmap]'
for ($i=0; $i -lt 7; $i++) {
    $paths = @(
        (Join-Path $SRC 'OneWayDoor\StaticStructure.000.png'),
        (Join-Path $SRC 'OneWayDoor\SignDetector.000.png'),
        (Join-Path $SRC ('OneWayDoor\SignLights.{0:D3}.png' -f ($i % 2))),
        (Join-Path $SRC ('OneWayDoor\ScanEffect.{0:D3}.png' -f ($i % 2))),
        (Join-Path $SRC ('OneWayDoor\OneWayGate.{0:D3}.png' -f $i))
    )
    $doorComps.Add([PropBuild]::Composite(1920,1080,$paths))
}
$all += PackRect $doorComps (UnionRect $doorComps) 110 'oneway' $true

# hive static
$hiveComps = New-Object 'System.Collections.Generic.List[System.Drawing.Bitmap]'
$hiveComps.Add([PropBuild]::Composite(1920,1080,@((Join-Path $SRC 'Beehive\Beehive.000.png'))))
$all += PackRect $hiveComps (UnionRect $hiveComps) 56 'beehive' $true

# bee, 7 frames
$beeComps = New-Object 'System.Collections.Generic.List[System.Drawing.Bitmap]'
for ($i=0; $i -lt 7; $i++) {
    $beeComps.Add([PropBuild]::Composite(1920,1080,@((Join-Path $SRC ('Beehive\Bee1.{0:D3}.png' -f $i)))))
}
$all += PackRect $beeComps (UnionRect $beeComps) 20 'bee' $false

# P1 base trap skins: saw / spring / arrow
$sawComps = New-Object 'System.Collections.Generic.List[System.Drawing.Bitmap]'
$sawComps.Add([PropBuild]::Composite(78,155,@((Join-Path $P1 'SpinSaw.000.png'))))
$sawRect = New-Object System.Drawing.Rectangle 0,0,78,84
$all += PackRect $sawComps $sawRect 44 'saw' $true

$springComps = New-Object 'System.Collections.Generic.List[System.Drawing.Bitmap]'
$springComps.Add([PropBuild]::Composite(400,400,@((Join-Path $P1 'SpringBoard.000.png'))))
$all += PackRect $springComps (UnionRect $springComps) 34 'spring' $true

$arrowDir = Get-ChildItem $P1 -Directory | Where-Object { Test-Path (Join-Path $_.FullName 'ArrowShooter.000.png') } | Select-Object -First 1
if (-not $arrowDir) { throw 'ArrowShooter folder not found.' }
$arrowComps = New-Object 'System.Collections.Generic.List[System.Drawing.Bitmap]'
for ($i=0; $i -lt 8; $i++) {
    $idx = [int][Math]::Floor($i * 25 / 8)
    $bmp = [PropBuild]::Composite(400,400,@((Join-Path $arrowDir.FullName ('ArrowShooter.{0:D3}.png' -f $idx))))
    $bmp.RotateFlip([System.Drawing.RotateFlipType]::Rotate90FlipNone)
    $arrowComps.Add($bmp)
}
$all += PackRect $arrowComps (UnionRect $arrowComps) 60 'arrow_shooter' $true

# P1 remaining base skins: board / honey / bomb
$all += SingleSheet (Join-Path $P1 'HoverPlatform.000.png') 26 'board'
$all += SingleSheet (Join-Path $P1 '_static\Honey.000.png') 22 'honey'
$all += SingleSheet (Join-Path $P1 'NewBombs\miniBomb.000.png') 36 'bomb'

# ASB arrow projectile + break effect (source arrow points up; rotate to the right)
$asb = Join-Path $P1 'ASB'
$arrowProj = New-Object 'System.Collections.Generic.List[System.Drawing.Bitmap]'
$bmp = [PropBuild]::Composite(400,400,@((Join-Path $asb 'ArrowBreaking.000.png')))
$bmp.RotateFlip([System.Drawing.RotateFlipType]::Rotate90FlipNone)
$arrowProj.Add($bmp)
$all += PackRect $arrowProj (UnionRect $arrowProj) 8 'arrow' $false

$arrowBreak = New-Object 'System.Collections.Generic.List[System.Drawing.Bitmap]'
for ($i=0; $i -lt 7; $i++) {
    $bmp = [PropBuild]::Composite(400,400,@((Join-Path $asb ('ArrowBreaking.{0:D3}.png' -f $i))))
    $bmp.RotateFlip([System.Drawing.RotateFlipType]::Rotate90FlipNone)
    $arrowBreak.Add($bmp)
}
$all += PackRect $arrowBreak (UnionRect $arrowBreak) 40 'arrow_break' $false

$all | Format-Table -AutoSize
foreach ($c in $cannonComps) { $c.Dispose() }
foreach ($c in $flameIdleComps) { $c.Dispose() }
foreach ($c in $flameFireComps) { $c.Dispose() }
foreach ($c in $doorComps) { $c.Dispose() }
foreach ($c in $hiveComps) { $c.Dispose() }
foreach ($c in $beeComps) { $c.Dispose() }
foreach ($c in $sawComps) { $c.Dispose() }
foreach ($c in $springComps) { $c.Dispose() }
foreach ($c in $arrowComps) { $c.Dispose() }
foreach ($c in $arrowProj) { $c.Dispose() }
foreach ($c in $arrowBreak) { $c.Dispose() }