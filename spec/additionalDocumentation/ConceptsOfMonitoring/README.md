# Concepts of Monitoring

## Basics

Monitoring vergleicht den Ist-Zustand im OperationalDS (ODS) mit dem Soll-Zustand im RunningDS (RDS) und trägt Änderungsbedarf in die ToDoListe ein.  

| DataStore Inhalte                          | Folge                                                                    |
|--------------------------------------------|--------------------------------------------------------------------------|
| Gerät existiert im ODS nicht               | Fall wird nicht sichtbar, weil Liste der Geräte im ODS abgearbeitet wird |
| Gerät existiert im RDS nicht               | keine Folge                                                              |
| Gerät im RDS definiert keinen Soll-Zustand | keine Folge                                                              |
| Soll-Zustand == Ist-Zustand                | keine Folge                                                              |
| Soll-Zustand != Ist-Zustand                | Eintrag in ToDoListe                                                     |

## Abgrenzung zur Implementierung

### Zusammenfassung

**Monitoring**  

- Stellt Abweichung des Soll-Zustands vom Ist-Zustand fest
- Legt den oder die nächsten Schritte fest
- Definiert die Reihenfolge (bestimmt damit auch, ob deterministisch oder chaotisch vorgegangen werden soll)*
- Beachtet die hardwarespezifischen Anforderungen an die Abfolge von Schritten
- Beachtet die aus dem Netzwerkkontext resultierenden Anforderungen an die Abfolge von Schritten
- Abstrahiert hardwarespezifische Details der Umsetzung, bzw. der Ansteuerung

**Implementation**  

- Setzt die festgelegten nächsten Schritte um
- Beachtet dabei das Hardwarespezifische (wie)
- Beachtet dabei die operativen Anforderungen (z.B. wann)

### Konkrete Umsetzung von deterministischem, bzw. chaotischem Vorgehen

Das Vorgeben einer konkreten Reihenfolge geschieht durch Eintragen jeweils genau eines nächsten Schrittes.  

### Zielkonflikt: nächsten Schritt festlegen / hardwarespezifisches abstrahieren

**Problemstellung**  
Die Aufgabe den nächsten Schritt im Monitoring festzulegen bezog sich zunächst auf Download und Aktivierung etc..  
Die Aufgabe hardwarespezifisches Verhalten im Monitoring zu abstrahieren bezog sich zunächst auf pot. notwendige Bestätigungsrequests etc..  
Aufgrund der HW-FW-, xFW-xFW- und Release-Release-Abhängigkeiten ist die Festlegung des nächsten Schrittes jedoch sehr viel hardwarespezifischer als initial angenommen.  

**Entscheidung**  
Die Festlegung des hardwarespezifischen nächsten Schrittes erfolgt im Monitoring.  

**Begründung**  
Die Darstellung der anstehenden Schritte im TicketingSystem erfolgt mit der Auflösung der Darstellung in [Deviation]. Werden eventuelle Abfolgen und Zwischenschritte erst in der Implementierung festgelegt, werden diese im TicketingSystem nicht transparent.  

**Folgen**  
Die Implementierung reduziert sich auf  
\- Geräteinterface  
\- Operative Anforderungen  
Das Monitoring  
\- wird dadurch sehr mächtig  
\- muss nach hardwarespezifischen Anforderungen strukturiert werden  
\- muss erweiterbar sein  
\- muss über Eigenschaften am DeviceModel und der FirmwareResource gesteuert werden  

## High Level Abfolge

- Feststellen der Abweichungen des Soll-Zustands vom Ist-Zustand
- Auflösen der Abhängigkeiten und Bestimmen der Komponente, die zuerst bearbeitet werden soll
- Festlegen des nächsten Schrittes in der Bearbeitung dieser Komponente
- Beauftragen des nächsten Schrittes (in der [Deviation])

### Zielkonflikt: Transparenz / Robustheit

**Problemstellung**  
Der nächste Schritt führt eventuell nicht unmittelbar zum Soll-Zustand (sondern zu einem notwendigen Zwischenzustand).  
Im TicketingSystem wird der Kontext nicht klar, wenn ausschließlich der nächste Schritt angezeigt wird.  

**Fragestellung:**  
Sollte das Monitoring Sequenzen an notwendigen Schritten berechnen und beauftragen?  

**Entscheidung**  
Nein, das Monitoring soll in jedem Durchgang nur den nächsten Schritt berechnen und beauftragen.  
(Jeder Schritt muss unteilbar zu einem stabil betreibbaren Zustand führen.)  

**Begründung**  
Beauftragen ganzer Sequenzen könnte zu dauerhaft teilweise ausgeführten Sequenzen führen, die sich auch bei Änderungen an den Vorgaben oder dem Netzzustand nicht auflösen.  

## Abhängigkeiten

**HW-FW-Abhängigkeiten**  
Wirken wie Ausschlusskriterien auf FirmwareRessourcen  

**xFW-xFW-Abhängigkeiten**  
Die Abhängigkeiten zwischen verschiedenen Firmwarekomponenten  
\- wirken wie Gruppierungen zu Firmwarepaketen  
\- und wirken auf die Abfolge von Schritten  

**Release-Release-Abhängigkeiten**  
Wirken auf die Abfolge von Schritten  

### Auflösung

Aufgrund der mehrdimensionalen Abhängigkeiten ergibt sich ein gekoppeltes, teilweise historienabhängiges Transitionssystem.  
Dieses kann generisch nur gelöst werden, indem man zunächst einen vollständigen und gültigen Transformationsplan vom Ist-Zustand (über alle Firmwarekomponenten!) zum Soll-Zustand berechnet, um dann quasi nur den ersten Schritt hiervon bei den ImplementationFunctions zu beauftragen.  

Ziel sollte sein, für die Hersteller SIAE und Ericsson nach Vereinfachungen zu suchen.  
Damit ist gemeint, dass vielleicht nicht von jedem potentiell möglichen Ist-Zustand aus ein idealer Weg zu Soll-Zustand gefunden werden muss.  
Potentiell mögliche Lösung könnte sein, bestimmte Zwischenzustände, die unabhängig vom Ist-Zustand immer erzwungen werden können, zu beauftragen und danach mit Hilfe einfach allgemeingültig zu beschreibender Schritte in jeden beliebigen zukünftig zu erwartenden Soll-Zustand zu überführen.  

## Overview

<p align="center">
  <img src="./diagrams/MonitoringOverview.png" alt="Monitoring Overview" width="600"/>
</p>
