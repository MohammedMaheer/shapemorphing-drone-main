#!/usr/bin/env python3
"""
MAVLink Bridge Server - Connects web app to real drone via MAVLink

This server acts as a bridge between:
- Your React web application (WebSocket)
- Real drone hardware (MAVLink via serial/UDP)

Supports:
- ArduPilot (Copter, Plane, Rover)
- PX4 flight controllers
- SITL simulators for testing

Requirements:
    pip install pymavlink websockets asyncio

Usage:
    python mavlink_server.py --serial /dev/ttyUSB0 --baud 57600
    python mavlink_server.py --udp 127.0.0.1:14550
    python mavlink_server.py --sitl  # For SITL testing
"""

import asyncio
import json
import argparse
import time
import logging
from typing import Dict, Set, Optional
from dataclasses import dataclass, asdict
from datetime import datetime

# MAVLink
try:
    from pymavlink import mavutil
    MAVLINK_AVAILABLE = True
except ImportError:
    MAVLINK_AVAILABLE = False
    print("Warning: pymavlink not installed. Run: pip install pymavlink")

# WebSockets
try:
    import websockets
    WEBSOCKETS_AVAILABLE = True
except ImportError:
    WEBSOCKETS_AVAILABLE = False
    print("Warning: websockets not installed. Run: pip install websockets")

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)


@dataclass
class DroneState:
    """Current drone state"""
    lat: float = 0.0
    lon: float = 0.0
    alt: float = 0.0
    relative_alt: float = 0.0
    vx: float = 0.0
    vy: float = 0.0
    vz: float = 0.0
    pitch: float = 0.0
    roll: float = 0.0
    yaw: float = 0.0
    heading: int = 0
    voltage: float = 0.0
    current: float = 0.0
    battery_remaining: int = 100
    satellites: int = 0
    fix_type: int = 0
    hdop: float = 0.0
    armed: bool = False
    mode: str = "UNKNOWN"
    system_status: int = 0


class MAVLinkBridge:
    """Bridge between MAVLink and WebSocket"""
    
    def __init__(self, connection_string: str):
        self.connection_string = connection_string
        self.mav = None
        self.state = DroneState()
        self.websocket_clients: Set = set()
        self.running = False
        self.telemetry_rate = 10  # Hz
        
        # MAVLink mode mapping
        self.mode_mapping = {
            0: 'STABILIZE',
            1: 'ACRO',
            2: 'ALT_HOLD',
            3: 'AUTO',
            4: 'GUIDED',
            5: 'LOITER',
            6: 'RTL',
            7: 'CIRCLE',
            9: 'LAND',
            11: 'DRIFT',
            13: 'SPORT',
            14: 'FLIP',
            15: 'AUTOTUNE',
            16: 'POSHOLD',
            17: 'BRAKE',
            18: 'THROW',
            19: 'AVOID_ADSB',
            20: 'GUIDED_NOGPS',
            21: 'SMART_RTL',
            22: 'FLOWHOLD',
            23: 'FOLLOW',
            24: 'ZIGZAG',
            25: 'SYSTEMID',
            26: 'AUTOROTATE'
        }
    
    async def connect(self) -> bool:
        """Connect to drone via MAVLink"""
        if not MAVLINK_AVAILABLE:
            logger.error("pymavlink not available")
            return False
        
        try:
            logger.info(f"Connecting to {self.connection_string}")
            self.mav = mavutil.mavlink_connection(
                self.connection_string,
                baud=57600,
                source_system=255,
                source_component=0
            )
            
            # Wait for heartbeat
            logger.info("Waiting for heartbeat...")
            heartbeat = self.mav.wait_heartbeat(timeout=10)
            
            if heartbeat:
                logger.info(f"Connected to system {self.mav.target_system}, component {self.mav.target_component}")
                self.running = True
                return True
            else:
                logger.error("No heartbeat received")
                return False
                
        except Exception as e:
            logger.error(f"Connection failed: {e}")
            return False
    
    async def disconnect(self):
        """Disconnect from drone"""
        self.running = False
        if self.mav:
            self.mav.close()
            self.mav = None
        logger.info("Disconnected from drone")
    
    async def read_mavlink_loop(self):
        """Read MAVLink messages and update state"""
        while self.running and self.mav:
            try:
                msg = self.mav.recv_match(blocking=False)
                if msg:
                    self._process_mavlink_message(msg)
                await asyncio.sleep(0.01)  # 100Hz poll rate
            except Exception as e:
                logger.error(f"MAVLink read error: {e}")
                await asyncio.sleep(0.1)
    
    def _process_mavlink_message(self, msg):
        """Process incoming MAVLink message"""
        msg_type = msg.get_type()
        
        if msg_type == 'HEARTBEAT':
            self.state.armed = msg.base_mode & mavutil.mavlink.MAV_MODE_FLAG_SAFETY_ARMED
            self.state.system_status = msg.system_status
            custom_mode = msg.custom_mode
            self.state.mode = self.mode_mapping.get(custom_mode, f"MODE_{custom_mode}")
            
        elif msg_type == 'GLOBAL_POSITION_INT':
            self.state.lat = msg.lat / 1e7
            self.state.lon = msg.lon / 1e7
            self.state.alt = msg.alt / 1000.0
            self.state.relative_alt = msg.relative_alt / 1000.0
            self.state.vx = msg.vx / 100.0
            self.state.vy = msg.vy / 100.0
            self.state.vz = msg.vz / 100.0
            self.state.heading = msg.hdg / 100
            
        elif msg_type == 'ATTITUDE':
            self.state.pitch = msg.pitch * 57.2958  # rad to deg
            self.state.roll = msg.roll * 57.2958
            self.state.yaw = msg.yaw * 57.2958
            
        elif msg_type == 'SYS_STATUS':
            self.state.voltage = msg.voltage_battery / 1000.0
            self.state.current = msg.current_battery / 100.0
            self.state.battery_remaining = msg.battery_remaining
            
        elif msg_type == 'GPS_RAW_INT':
            self.state.satellites = msg.satellites_visible
            self.state.fix_type = msg.fix_type
            self.state.hdop = msg.eph / 100.0 if msg.eph != 65535 else 0
    
    async def send_telemetry_loop(self):
        """Send telemetry to WebSocket clients"""
        while self.running:
            if self.websocket_clients:
                telemetry = {
                    'type': 'TELEMETRY',
                    'timestamp': int(time.time() * 1000),
                    **asdict(self.state)
                }
                message = json.dumps(telemetry)
                
                # Send to all connected clients
                disconnected = set()
                for ws in self.websocket_clients:
                    try:
                        await ws.send(message)
                    except websockets.exceptions.ConnectionClosed:
                        disconnected.add(ws)
                
                # Remove disconnected clients
                self.websocket_clients -= disconnected
            
            await asyncio.sleep(1.0 / self.telemetry_rate)
    
    async def handle_websocket(self, websocket, path):
        """Handle WebSocket connection from web app"""
        logger.info(f"New WebSocket connection from {websocket.remote_address}")
        self.websocket_clients.add(websocket)
        
        # Send initial state
        await websocket.send(json.dumps({
            'type': 'STATUS',
            'text': 'Connected to MAVLink bridge'
        }))
        
        try:
            async for message in websocket:
                await self._handle_command(websocket, message)
        except websockets.exceptions.ConnectionClosed:
            logger.info(f"WebSocket connection closed: {websocket.remote_address}")
        finally:
            self.websocket_clients.discard(websocket)
    
    async def _handle_command(self, websocket, message: str):
        """Handle command from web app"""
        try:
            cmd = json.loads(message)
            cmd_type = cmd.get('type', '')
            
            logger.info(f"Received command: {cmd_type}")
            
            if cmd_type == 'HEARTBEAT':
                # Respond to heartbeat
                await websocket.send(json.dumps({
                    'type': 'HEARTBEAT',
                    'timestamp': int(time.time() * 1000),
                    'armed': self.state.armed,
                    'mode': self.state.mode
                }))
                
            elif cmd_type == 'COMMAND':
                await self._execute_command(cmd, websocket)
                
            elif cmd_type == 'SET_MODE':
                await self._set_mode(cmd.get('mode'), websocket)
                
            elif cmd_type == 'GOTO':
                await self._goto_position(cmd, websocket)
                
            elif cmd_type == 'SET_VELOCITY':
                await self._set_velocity(cmd, websocket)
                
            elif cmd_type == 'MISSION_UPLOAD':
                await self._upload_mission(cmd.get('waypoints', []), websocket)
                
            else:
                logger.warning(f"Unknown command type: {cmd_type}")
                
        except json.JSONDecodeError:
            logger.error(f"Invalid JSON: {message}")
        except Exception as e:
            logger.error(f"Command handling error: {e}")
            await websocket.send(json.dumps({
                'type': 'ERROR',
                'text': str(e)
            }))
    
    async def _execute_command(self, cmd: Dict, websocket):
        """Execute MAVLink command"""
        if not self.mav:
            return
        
        command = cmd.get('command')
        
        if command == 400:  # ARM/DISARM
            arm = cmd.get('param1', 0) == 1
            self.mav.mav.command_long_send(
                self.mav.target_system,
                self.mav.target_component,
                mavutil.mavlink.MAV_CMD_COMPONENT_ARM_DISARM,
                0,  # confirmation
                1 if arm else 0,  # arm/disarm
                0, 0, 0, 0, 0, 0
            )
            logger.info(f"{'Arming' if arm else 'Disarming'} motors")
            
        elif command == 22:  # TAKEOFF
            altitude = cmd.get('param7', 10)
            self.mav.mav.command_long_send(
                self.mav.target_system,
                self.mav.target_component,
                mavutil.mavlink.MAV_CMD_NAV_TAKEOFF,
                0,
                0, 0, 0, 0, 0, 0,
                altitude
            )
            logger.info(f"Takeoff to {altitude}m")
            
        elif command == 21:  # LAND
            self.mav.mav.command_long_send(
                self.mav.target_system,
                self.mav.target_component,
                mavutil.mavlink.MAV_CMD_NAV_LAND,
                0,
                0, 0, 0, 0, 0, 0, 0
            )
            logger.info("Landing")
            
        elif command == 211:  # GRIPPER
            gripper_action = cmd.get('param2', 0)  # 0=release, 1=grab
            self.mav.mav.command_long_send(
                self.mav.target_system,
                self.mav.target_component,
                mavutil.mavlink.MAV_CMD_DO_GRIPPER,
                0,
                cmd.get('param1', 1),  # gripper instance
                gripper_action,
                0, 0, 0, 0, 0
            )
            logger.info(f"Gripper {'close' if gripper_action else 'open'}")
        
        # Send acknowledgment
        await websocket.send(json.dumps({
            'type': 'COMMAND_ACK',
            'command': command,
            'result': 0  # MAV_RESULT_ACCEPTED
        }))
    
    async def _set_mode(self, mode: int, websocket):
        """Set flight mode"""
        if not self.mav:
            return
        
        # Get mode ID
        mode_id = mode if isinstance(mode, int) else {
            'STABILIZE': 0, 'ALT_HOLD': 2, 'AUTO': 3, 'GUIDED': 4,
            'LOITER': 5, 'RTL': 6, 'LAND': 9
        }.get(str(mode).upper(), 0)
        
        self.mav.mav.set_mode_send(
            self.mav.target_system,
            mavutil.mavlink.MAV_MODE_FLAG_CUSTOM_MODE_ENABLED,
            mode_id
        )
        
        logger.info(f"Setting mode to {mode}")
        await websocket.send(json.dumps({
            'type': 'STATUS',
            'text': f'Mode set to {self.mode_mapping.get(mode_id, mode)}'
        }))
    
    async def _goto_position(self, cmd: Dict, websocket):
        """Go to GPS position"""
        if not self.mav:
            return
        
        lat = cmd.get('lat', 0)
        lon = cmd.get('lon', 0)
        alt = cmd.get('alt', 10)
        
        self.mav.mav.set_position_target_global_int_send(
            0,  # time_boot_ms
            self.mav.target_system,
            self.mav.target_component,
            mavutil.mavlink.MAV_FRAME_GLOBAL_RELATIVE_ALT_INT,
            0b0000111111111000,  # type_mask (only position)
            int(lat * 1e7),
            int(lon * 1e7),
            alt,
            0, 0, 0,  # velocity
            0, 0, 0,  # acceleration
            0, 0  # yaw, yaw_rate
        )
        
        logger.info(f"Going to {lat:.6f}, {lon:.6f} at {alt}m")
        await websocket.send(json.dumps({
            'type': 'STATUS',
            'text': f'Flying to {lat:.6f}, {lon:.6f}'
        }))
    
    async def _set_velocity(self, cmd: Dict, websocket):
        """Set velocity in body frame"""
        if not self.mav:
            return
        
        vx = cmd.get('vx', 0)
        vy = cmd.get('vy', 0)
        vz = cmd.get('vz', 0)
        yaw_rate = cmd.get('yaw_rate', 0)
        
        self.mav.mav.set_position_target_local_ned_send(
            0,
            self.mav.target_system,
            self.mav.target_component,
            mavutil.mavlink.MAV_FRAME_BODY_NED,
            0b0000111111000111,  # type_mask (only velocity)
            0, 0, 0,  # position
            vx, vy, vz,  # velocity
            0, 0, 0,  # acceleration
            0, yaw_rate * 0.0174533  # yaw, yaw_rate (deg to rad)
        )
    
    async def _upload_mission(self, waypoints: list, websocket):
        """Upload mission waypoints"""
        if not self.mav or not waypoints:
            return
        
        logger.info(f"Uploading {len(waypoints)} waypoints")
        
        # Clear existing mission
        self.mav.mav.mission_clear_all_send(
            self.mav.target_system,
            self.mav.target_component
        )
        await asyncio.sleep(0.1)
        
        # Send mission count
        self.mav.mav.mission_count_send(
            self.mav.target_system,
            self.mav.target_component,
            len(waypoints)
        )
        
        # Wait for mission request and send items
        for i, wp in enumerate(waypoints):
            # Wait for MISSION_REQUEST
            msg = self.mav.recv_match(type='MISSION_REQUEST', blocking=True, timeout=5)
            if msg and msg.seq == i:
                self.mav.mav.mission_item_int_send(
                    self.mav.target_system,
                    self.mav.target_component,
                    i,  # seq
                    mavutil.mavlink.MAV_FRAME_GLOBAL_RELATIVE_ALT_INT,
                    wp.get('command', mavutil.mavlink.MAV_CMD_NAV_WAYPOINT),
                    0,  # current
                    wp.get('autocontinue', 1),
                    wp.get('param1', 0),
                    wp.get('param2', 0),
                    wp.get('param3', 0),
                    wp.get('param4', 0),
                    int(wp.get('lat', 0) * 1e7),
                    int(wp.get('lon', 0) * 1e7),
                    wp.get('alt', 10)
                )
        
        # Wait for MISSION_ACK
        msg = self.mav.recv_match(type='MISSION_ACK', blocking=True, timeout=5)
        result = msg.type if msg else 1
        
        await websocket.send(json.dumps({
            'type': 'MISSION_ACK',
            'result': result
        }))
        
        if result == 0:
            logger.info("Mission uploaded successfully")
        else:
            logger.error(f"Mission upload failed: {result}")


async def main():
    """Main entry point"""
    parser = argparse.ArgumentParser(description='MAVLink Bridge Server')
    parser.add_argument('--serial', help='Serial port (e.g., /dev/ttyUSB0, COM3)')
    parser.add_argument('--baud', type=int, default=57600, help='Serial baud rate')
    parser.add_argument('--udp', help='UDP connection (e.g., 127.0.0.1:14550)')
    parser.add_argument('--sitl', action='store_true', help='Connect to SITL on localhost')
    parser.add_argument('--ws-port', type=int, default=8765, help='WebSocket port')
    parser.add_argument('--ws-host', default='0.0.0.0', help='WebSocket host')
    
    args = parser.parse_args()
    
    # Determine connection string
    if args.sitl:
        connection_string = 'udp:127.0.0.1:14550'
    elif args.serial:
        connection_string = f'{args.serial}'
    elif args.udp:
        connection_string = f'udp:{args.udp}'
    else:
        # Default: try SITL
        connection_string = 'udp:127.0.0.1:14550'
        logger.info("No connection specified, defaulting to SITL")
    
    if not MAVLINK_AVAILABLE or not WEBSOCKETS_AVAILABLE:
        logger.error("Required packages not available. Install with:")
        logger.error("  pip install pymavlink websockets")
        return
    
    # Create bridge
    bridge = MAVLinkBridge(connection_string)
    
    # Connect to drone
    if not await bridge.connect():
        logger.error("Failed to connect to drone")
        return
    
    # Start WebSocket server
    logger.info(f"Starting WebSocket server on ws://{args.ws_host}:{args.ws_port}")
    
    ws_server = await websockets.serve(
        bridge.handle_websocket,
        args.ws_host,
        args.ws_port
    )
    
    # Run event loops
    try:
        await asyncio.gather(
            bridge.read_mavlink_loop(),
            bridge.send_telemetry_loop(),
            ws_server.wait_closed()
        )
    except KeyboardInterrupt:
        logger.info("Shutting down...")
    finally:
        await bridge.disconnect()
        ws_server.close()


if __name__ == '__main__':
    print("""
    ╔══════════════════════════════════════════════════════════════╗
    ║           Shape-Morphing Drone - MAVLink Bridge              ║
    ╠══════════════════════════════════════════════════════════════╣
    ║  Connects your React app to real drones via MAVLink          ║
    ║                                                              ║
    ║  Usage:                                                      ║
    ║    python mavlink_server.py --sitl          # For testing    ║
    ║    python mavlink_server.py --serial /dev/ttyUSB0            ║
    ║    python mavlink_server.py --udp 192.168.1.1:14550          ║
    ║                                                              ║
    ║  Then connect your web app to ws://localhost:8765            ║
    ╚══════════════════════════════════════════════════════════════╝
    """)
    asyncio.run(main())
